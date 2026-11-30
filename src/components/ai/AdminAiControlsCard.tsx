import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  Activity,
  Bot,
  Globe,
  KeyRound,
  Save,
  ShieldCheck,
  SlidersHorizontal,
  Trash2,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AI_MODEL_OPTIONS,
  AI_SEARCH_PROVIDER_OPTIONS,
  type AiModelId,
  type AiSearchProviderId,
} from "@/lib/ai";
import { fetchAdminAiSettings, updateAdminAiSettingsClient } from "@/lib/ai-client";
import { formatFirestoreDate } from "@/lib/firebase";

export function AdminAiControlsCard({
  user,
  settingsUrl = "/api/ai/admin/settings",
}: {
  user: User;
  settingsUrl?: string;
}) {
  const queryClient = useQueryClient();
  const settingsQuery = useQuery({
    queryKey: ["admin-ai-settings", user.uid, settingsUrl],
    queryFn: () => fetchAdminAiSettings(user, settingsUrl),
  });

  const [enabled, setEnabled] = useState(true);
  const [model, setModel] = useState<AiModelId>("gemini-4-hydrogen");
  const [searchProvider, setSearchProvider] = useState<AiSearchProviderId>("none");
  const [memberHourlyLimit, setMemberHourlyLimit] = useState("40");
  const [guestHourlyLimit, setGuestHourlyLimit] = useState("12");
  const [maxInputChars, setMaxInputChars] = useState("1500");
  const [maintenanceMessage, setMaintenanceMessage] = useState("");
  const [geminiApiKeyInput, setGeminiApiKeyInput] = useState("");
  const [searchApiKeyInput, setSearchApiKeyInput] = useState("");
  const [searchEngineIdInput, setSearchEngineIdInput] = useState("");
  const [saving, setSaving] = useState(false);

  const data = settingsQuery.data;

  useEffect(() => {
    if (!data) return;
    setEnabled(data.settings.enabled);
    setModel(data.settings.model);
    setSearchProvider(data.settings.searchProvider);
    setMemberHourlyLimit(String(data.settings.memberHourlyLimit));
    setGuestHourlyLimit(String(data.settings.guestHourlyLimit));
    setMaxInputChars(String(data.settings.maxInputChars));
    setMaintenanceMessage(data.settings.maintenanceMessage);
  }, [data]);

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const updated = await updateAdminAiSettingsClient(
        user,
        {
          enabled,
          model,
          searchProvider,
          memberHourlyLimit: Number(memberHourlyLimit),
          guestHourlyLimit: Number(guestHourlyLimit),
          maxInputChars: Number(maxInputChars),
          maintenanceMessage,
          ...(geminiApiKeyInput.trim() ? { geminiApiKey: geminiApiKeyInput.trim() } : {}),
          ...(searchApiKeyInput.trim() ? { searchApiKey: searchApiKeyInput.trim() } : {}),
          ...(searchEngineIdInput.trim() ? { searchEngineId: searchEngineIdInput.trim() } : {}),
        },
        settingsUrl,
      );
      queryClient.setQueryData(["admin-ai-settings", user.uid, settingsUrl], updated);
      queryClient.setQueryData(["admin-ai-settings", user.uid], updated);
      await queryClient.invalidateQueries({ queryKey: ["freecity-ai-status"] });
      setGeminiApiKeyInput("");
      setSearchApiKeyInput("");
      setSearchEngineIdInput("");
      toast.success("FREE CITY AI controls updated.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save AI settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearSecret(field: "gemini" | "searchKey" | "engineId") {
    setSaving(true);
    try {
      const updated = await updateAdminAiSettingsClient(
        user,
        {
          ...(field === "gemini" ? { clearGeminiApiKey: true } : {}),
          ...(field === "searchKey" ? { clearSearchApiKey: true } : {}),
          ...(field === "engineId" ? { clearSearchEngineId: true } : {}),
        },
        settingsUrl,
      );
      queryClient.setQueryData(["admin-ai-settings", user.uid, settingsUrl], updated);
      queryClient.setQueryData(["admin-ai-settings", user.uid], updated);
      await queryClient.invalidateQueries({ queryKey: ["freecity-ai-status"] });
      toast.success("Stored server override cleared.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear credential override.");
    } finally {
      setSaving(false);
    }
  }

  const selectedProviderMeta = AI_SEARCH_PROVIDER_OPTIONS.find((p) => p.id === searchProvider);

  return (
    <div className="animate-fade-up glass rounded-3xl p-6 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-display text-2xl font-extrabold uppercase tracking-wide">
          <Bot className="h-6 w-6 text-electric" /> FREE CITY AI Controls (Admin Only)
        </h2>
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-electric">
          <ShieldCheck className="h-4 w-4" /> Designated Admin Only
        </span>
      </div>

      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Configure Gemini model selection, AI availability, internet search provider, hourly rate
        limits, and server-side API credentials. Submitted keys are write-only and never returned to
        browser code.
      </p>

      {settingsQuery.isPending ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl border border-glass-border" />
      ) : settingsQuery.isError ? (
        <p className="mt-4 text-sm text-destructive">
          {settingsQuery.error instanceof Error
            ? settingsQuery.error.message
            : "Could not load Admin AI settings."}
        </p>
      ) : data ? (
        <>
          {/* Basic Usage Monitoring */}
          <div className="mt-6 rounded-2xl border border-glass-border bg-black/20 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-electric">
                <Activity className="h-4 w-4" /> Basic Usage Monitoring
              </h3>
              <span className="text-xs text-muted-foreground">
                Storage:{" "}
                <strong className="text-foreground">
                  {data.persistenceMode === "firestore"
                    ? "Encrypted Server Vault"
                    : "Server Runtime"}
                </strong>
              </span>
            </div>

            <dl className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <div className="rounded-xl border border-glass-border p-3.5">
                <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Total Requests
                </dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums text-foreground">
                  {data.usage.totalRequests}
                </dd>
              </div>
              <div className="rounded-xl border border-glass-border p-3.5">
                <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Members
                </dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums text-electric">
                  {data.usage.memberRequests}
                </dd>
              </div>
              <div className="rounded-xl border border-glass-border p-3.5">
                <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Visitors
                </dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums text-foreground">
                  {data.usage.guestRequests}
                </dd>
              </div>
              <div className="rounded-xl border border-glass-border p-3.5">
                <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Web Searches
                </dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums text-neon-pink">
                  {data.usage.searchRequests}
                </dd>
              </div>
              <div className="rounded-xl border border-glass-border p-3.5">
                <dt className="text-[11px] font-bold uppercase tracking-[0.16em] text-muted-foreground">
                  Errors
                </dt>
                <dd className="mt-1 font-display text-2xl font-black tabular-nums text-foreground">
                  {data.usage.errorCount}
                </dd>
              </div>
            </dl>
            <p className="mt-3 text-xs text-muted-foreground">
              Last activity:{" "}
              <span className="text-foreground">
                {data.usage.lastRequestAt
                  ? formatFirestoreDate(data.usage.lastRequestAt)
                  : "No AI requests yet"}
              </span>
            </p>
          </div>

          <form onSubmit={handleSave} className="mt-6 space-y-6">
            {/* Availability & Model */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-glass-border p-5">
                <Label htmlFor="admin-ai-enabled" className="flex items-center gap-2">
                  <SlidersHorizontal className="h-4 w-4 text-electric" /> AI Availability
                </Label>
                <div className="mt-2 flex items-center gap-3">
                  <input
                    id="admin-ai-enabled"
                    type="checkbox"
                    checked={enabled}
                    onChange={(e) => setEnabled(e.target.checked)}
                    className="h-4 w-4 accent-purple-500"
                  />
                  <span className="text-sm font-medium text-foreground">
                    {enabled ? "Enabled on every Free City page" : "Paused (maintenance mode)"}
                  </span>
                </div>
                <Label
                  htmlFor="admin-ai-maintenance"
                  className="mt-3 block text-xs text-muted-foreground"
                >
                  Paused notice shown to users
                </Label>
                <Input
                  id="admin-ai-maintenance"
                  value={maintenanceMessage}
                  onChange={(e) => setMaintenanceMessage(e.target.value)}
                  maxLength={300}
                />
              </div>

              <div className="space-y-2 rounded-2xl border border-glass-border p-5">
                <Label htmlFor="admin-ai-model">Gemini AI Model</Label>
                <select
                  id="admin-ai-model"
                  value={model}
                  onChange={(e) => setModel(e.target.value as AiModelId)}
                  className="flex h-11 w-full rounded-xl border border-glass-border bg-[#0e091f] px-3 text-sm text-foreground focus-visible:border-electric focus-visible:outline-none"
                >
                  {AI_MODEL_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  {AI_MODEL_OPTIONS.find((opt) => opt.id === model)?.description}
                </p>
              </div>
            </div>

            {/* Internet Search Provider & Usage Limits */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-glass-border p-5">
                <Label htmlFor="admin-ai-search-provider" className="flex items-center gap-2">
                  <Globe className="h-4 w-4 text-electric" /> Internet Search Provider
                </Label>
                <select
                  id="admin-ai-search-provider"
                  value={searchProvider}
                  onChange={(e) => setSearchProvider(e.target.value as AiSearchProviderId)}
                  className="flex h-11 w-full rounded-xl border border-glass-border bg-[#0e091f] px-3 text-sm text-foreground focus-visible:border-electric focus-visible:outline-none"
                >
                  {AI_SEARCH_PROVIDER_OPTIONS.map((opt) => (
                    <option key={opt.id} value={opt.id}>
                      {opt.label}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">{selectedProviderMeta?.description}</p>
              </div>

              <div className="grid gap-3 rounded-2xl border border-glass-border p-5 sm:grid-cols-3">
                <div className="space-y-1.5">
                  <Label htmlFor="admin-ai-member-limit" className="text-xs">
                    Member / hr
                  </Label>
                  <Input
                    id="admin-ai-member-limit"
                    type="number"
                    min={1}
                    max={500}
                    value={memberHourlyLimit}
                    onChange={(e) => setMemberHourlyLimit(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-ai-guest-limit" className="text-xs">
                    Visitor / hr
                  </Label>
                  <Input
                    id="admin-ai-guest-limit"
                    type="number"
                    min={0}
                    max={100}
                    value={guestHourlyLimit}
                    onChange={(e) => setGuestHourlyLimit(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
                <div className="space-y-1.5">
                  <Label htmlFor="admin-ai-max-chars" className="text-xs">
                    Max chars
                  </Label>
                  <Input
                    id="admin-ai-max-chars"
                    type="number"
                    min={100}
                    max={4000}
                    value={maxInputChars}
                    onChange={(e) => setMaxInputChars(e.target.value)}
                    className="tabular-nums"
                  />
                </div>
              </div>
            </div>

            {/* Write-only Server Credentials */}
            <div className="space-y-4 rounded-2xl border border-glass-border p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-electric">
                  <KeyRound className="h-4 w-4" /> Server API Credentials (Write-Only)
                </h3>
                <span className="text-xs text-muted-foreground">Write-only server storage</span>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="admin-ai-gemini-key">Gemini API Key</Label>
                    <span className="text-xs text-muted-foreground">
                      {data.credentials.geminiKeyConfigured
                        ? `Configured (${data.credentials.geminiKeySource}: ${data.credentials.geminiKeyMasked ?? "set"})`
                        : "Not configured"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="admin-ai-gemini-key"
                      type="password"
                      autoComplete="new-password"
                      value={geminiApiKeyInput}
                      onChange={(e) => setGeminiApiKeyInput(e.target.value)}
                      placeholder="Enter new Gemini API key (write-only)"
                    />
                    {data.credentials.geminiKeySource === "admin_store" && (
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        onClick={() => handleClearSecret("gemini")}
                        disabled={saving}
                        aria-label="Clear stored Gemini API key"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="admin-ai-search-key">Search Provider API Key</Label>
                    <span className="text-xs text-muted-foreground">
                      {data.credentials.searchKeyConfigured
                        ? `Configured (${data.credentials.searchKeySource}: ${data.credentials.searchKeyMasked ?? "set"})`
                        : "Not configured"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="admin-ai-search-key"
                      type="password"
                      autoComplete="new-password"
                      value={searchApiKeyInput}
                      onChange={(e) => setSearchApiKeyInput(e.target.value)}
                      placeholder="Paste Tavily / Serper / Google CSE API key"
                    />
                    {data.credentials.searchKeySource === "admin_store" && (
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        onClick={() => handleClearSecret("searchKey")}
                        disabled={saving}
                        aria-label="Clear stored Search API key"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                {searchProvider === "google_custom_search" && (
                  <div className="space-y-2 md:col-span-2">
                    <div className="flex items-center justify-between gap-2">
                      <Label htmlFor="admin-ai-search-engine-id">
                        Google Programmable Search Engine ID (cx)
                      </Label>
                      <span className="text-xs text-muted-foreground">
                        {data.credentials.searchEngineIdConfigured
                          ? `Configured (${data.credentials.searchEngineIdMasked ?? "set"})`
                          : "Not configured"}
                      </span>
                    </div>
                    <div className="flex gap-2">
                      <Input
                        id="admin-ai-search-engine-id"
                        type="text"
                        value={searchEngineIdInput}
                        onChange={(e) => setSearchEngineIdInput(e.target.value)}
                        placeholder="Paste Google Custom Search Engine cx ID"
                      />
                      {data.credentials.searchEngineIdConfigured && (
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          onClick={() => handleClearSecret("engineId")}
                          disabled={saving}
                          aria-label="Clear stored Search Engine ID"
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      )}
                    </div>
                  </div>
                )}
              </div>
            </div>

            <Button
              type="submit"
              variant="neon"
              size="xl"
              disabled={saving}
              className="w-full sm:w-auto"
            >
              <Save className="h-4 w-4" />
              {saving ? "Saving AI Settings…" : "Save AI Controls"}
            </Button>
          </form>
        </>
      ) : null}
    </div>
  );
}
