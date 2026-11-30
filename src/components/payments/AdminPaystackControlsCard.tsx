import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  Copy,
  CreditCard,
  KeyRound,
  Link2,
  RefreshCw,
  Save,
  ShieldCheck,
  Trash2,
} from "lucide-react";
import { useEffect, useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  ALL_ACTIVE_PAYMENT_METHOD_IDS,
  PAYSTACK_CALLBACK_PATH,
  PAYSTACK_PORTAL_ORIGINS,
  PAYSTACK_TOPUP_CALLBACK_PATH,
  PAYSTACK_VIP_CALLBACK_PATH,
  PAYSTACK_WEBHOOK_PATH,
  SUPPORTED_CURRENCIES,
  type ActivePaymentMethodId,
  type SupportedCurrency,
} from "@/lib/payments";
import {
  fetchAdminPaystackSettings,
  testAdminPaystackConnectionClient,
  updateAdminPaystackSettingsClient,
  type AdminPaystackTestResponse,
} from "@/lib/payments-client";

const METHOD_LABELS: Record<ActivePaymentMethodId, { title: string; description: string }> = {
  paystack_card_bank: {
    title: "Card & Bank (Visa, Mastercard, Verve)",
    description: "Enables card, bank_transfer, bank, and ussd on Paystack Hosted Checkout",
  },
  paystack_all: {
    title: "All Nigerian Paystack Channels",
    description: "Configures card, bank_transfer, bank, and ussd for Nigerian NGN payments",
  },
  paystack_ussd_mobile: {
    title: "Bank Transfer & USSD",
    description: "Prioritizes bank_transfer and ussd alongside card and bank on Paystack",
  },
  paystack_google_pay: {
    title: "Google Pay via Paystack",
    description: "Only shown to customers when Paystack Merchant ID & Google Pay are configured",
  },
};

export function AdminPaystackControlsCard({
  user,
  apiBase = "/api/payments/admin",
}: {
  user: User;
  apiBase?: string;
}) {
  const queryClient = useQueryClient();
  const settingsUrl = `${apiBase}/settings`;
  const testUrl = `${apiBase}/test`;
  const settingsQuery = useQuery({
    queryKey: ["admin-paystack-settings", user.uid, settingsUrl],
    queryFn: () => fetchAdminPaystackSettings(user, settingsUrl),
  });

  const [currency, setCurrency] = useState<SupportedCurrency>("NGN");
  const [enabledMethods, setEnabledMethods] = useState<ActivePaymentMethodId[]>([
    ...ALL_ACTIVE_PAYMENT_METHOD_IDS,
  ]);
  const [callbackUrlOverride, setCallbackUrlOverride] = useState("");
  const [secretKeyInput, setSecretKeyInput] = useState("");
  const [publicKeyInput, setPublicKeyInput] = useState("");
  const [paystackMerchantId, setPaystackMerchantId] = useState("");
  const [googlePayMerchantId, setGooglePayMerchantId] = useState("");
  const [googlePayEnvironment, setGooglePayEnvironment] = useState<"TEST" | "PRODUCTION">("TEST");
  const [saving, setSaving] = useState(false);
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState<AdminPaystackTestResponse | null>(null);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);

  const data = settingsQuery.data;

  useEffect(() => {
    if (!data) return;
    setCurrency(data.currency);
    setEnabledMethods(data.enabledMethods);
    setCallbackUrlOverride(data.callbackUrlOverride ?? "");
    setPaystackMerchantId(data.paystackMerchantId ?? "");
    setGooglePayMerchantId(data.googlePayMerchantId ?? "");
    setGooglePayEnvironment(data.googlePayEnvironment);
  }, [data]);

  function toggleMethod(methodId: ActivePaymentMethodId) {
    setEnabledMethods((prev) => {
      if (prev.includes(methodId)) {
        if (prev.length === 1) {
          toast.info("Keep at least one active Paystack payment method enabled.");
          return prev;
        }
        return prev.filter((item) => item !== methodId);
      }
      return [...prev, methodId];
    });
  }

  async function handleSave(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    setTestResult(null);
    try {
      const updated = await updateAdminPaystackSettingsClient(
        user,
        {
          currency,
          enabledMethods,
          callbackUrlOverride: callbackUrlOverride.trim() || null,
          paystackMerchantId: paystackMerchantId.trim(),
          googlePayMerchantId: googlePayMerchantId.trim(),
          googlePayEnvironment,
          ...(secretKeyInput.trim() ? { secretKey: secretKeyInput.trim() } : {}),
          ...(publicKeyInput.trim() ? { publicKey: publicKeyInput.trim() } : {}),
        },
        settingsUrl,
      );
      queryClient.setQueryData(["admin-paystack-settings", user.uid, settingsUrl], updated);
      queryClient.setQueryData(["admin-paystack-settings", user.uid], updated);
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["payments-config", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["vip-status", user.uid] }),
      ]);
      setSecretKeyInput("");
      setPublicKeyInput("");
      toast.success(`Paystack payment settings saved (${updated.currency}).`);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save Paystack settings.");
    } finally {
      setSaving(false);
    }
  }

  async function handleClearStoredKey(which: "secret" | "public") {
    setSaving(true);
    try {
      const updated = await updateAdminPaystackSettingsClient(
        user,
        which === "secret" ? { clearStoredSecretKey: true } : { clearStoredPublicKey: true },
        settingsUrl,
      );
      queryClient.setQueryData(["admin-paystack-settings", user.uid, settingsUrl], updated);
      queryClient.setQueryData(["admin-paystack-settings", user.uid], updated);
      await queryClient.invalidateQueries({ queryKey: ["payments-config", user.uid] });
      toast.success("Stored Paystack key override cleared.");
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear stored Paystack key.");
    } finally {
      setSaving(false);
    }
  }

  async function handleTestConnection() {
    setTesting(true);
    try {
      const res = await testAdminPaystackConnectionClient(user, testUrl);
      setTestResult(res);
      if (res.ok) {
        toast.success(res.message);
      } else {
        toast.error(res.message);
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not test Paystack connection.");
    } finally {
      setTesting(false);
    }
  }

  async function handleCopyUrl(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedUrl(value);
      toast.success(`${label} copied.`);
      setTimeout(() => {
        setCopiedUrl((curr) => (curr === value ? null : curr));
      }, 2000);
    } catch {
      toast.error("Could not copy to clipboard.");
    }
  }

  const [currentOrigin, setCurrentOrigin] = useState<string | null>(null);

  useEffect(() => {
    setCurrentOrigin(window.location.origin);
  }, []);

  const originRows = [
    ...(currentOrigin && !PAYSTACK_PORTAL_ORIGINS.some((o) => o.origin === currentOrigin)
      ? [{ label: "Current Origin", origin: currentOrigin }]
      : []),
    ...PAYSTACK_PORTAL_ORIGINS,
  ];

  return (
    <div className="animate-fade-up glass rounded-3xl p-6 md:p-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="flex items-center gap-3 font-display text-2xl font-extrabold uppercase tracking-wide">
          <CreditCard className="h-6 w-6 text-amber-300" /> Paystack Payment &amp; Callback Settings
          (Admin Only)
        </h2>
        <span className="flex items-center gap-1.5 text-xs font-bold uppercase tracking-[0.2em] text-electric">
          <ShieldCheck className="h-4 w-4" /> Secret Key Server-Only
        </span>
      </div>

      <p className="mt-3 max-w-2xl text-sm leading-relaxed text-muted-foreground">
        Configure your live or test Paystack Secret Key, Public Key, settlement currency, active
        checkout payment methods, and copy the exact Callback &amp; Webhook URLs for your Paystack
        Dashboard.
      </p>

      {settingsQuery.isPending ? (
        <div className="mt-6 h-40 animate-pulse rounded-2xl border border-glass-border" />
      ) : settingsQuery.isError ? (
        <p className="mt-4 text-sm text-destructive">
          {settingsQuery.error instanceof Error
            ? settingsQuery.error.message
            : "Could not load Paystack settings."}
        </p>
      ) : data ? (
        <>
          {data.keyFormatWarning && (
            <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-amber-400/50 bg-amber-500/10 p-4 text-xs text-amber-100">
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-amber-300" />
              <span>{data.keyFormatWarning}</span>
            </div>
          )}

          {/* Paystack Dashboard Callback & Webhook URLs */}
          <div className="mt-6 space-y-4 rounded-2xl border border-glass-border bg-black/20 p-5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-electric">
                <Link2 className="h-4 w-4" /> Paystack Dashboard Callback &amp; Webhook URLs
              </h3>
              <span className="text-xs text-muted-foreground">
                Paste into{" "}
                <strong className="text-foreground">
                  Paystack Dashboard → Settings → API Keys &amp; Webhooks
                </strong>
              </span>
            </div>

            <p className="text-xs leading-relaxed text-muted-foreground">
              Use the <strong className="text-foreground">Unified Callback URL</strong> (
              <code>{PAYSTACK_CALLBACK_PATH}</code>) in Paystack&apos;s single Callback URL box—it
              automatically routes FC Top-Up purchases to{" "}
              <code>{PAYSTACK_TOPUP_CALLBACK_PATH}</code> and VIP Titans memberships to{" "}
              <code>{PAYSTACK_VIP_CALLBACK_PATH}</code>.
            </p>

            <div className="space-y-3">
              {originRows.map((entry) => {
                const callbackUrl = `${entry.origin}${PAYSTACK_CALLBACK_PATH}`;
                const webhookUrl = `${entry.origin}${PAYSTACK_WEBHOOK_PATH}`;
                return (
                  <div
                    key={entry.origin}
                    className="space-y-2 rounded-xl border border-glass-border/80 bg-background/50 p-3.5"
                  >
                    <p className="text-[11px] font-bold uppercase tracking-[0.18em] text-amber-300">
                      {entry.label}
                    </p>

                    <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                          Callback URL (Paste in Paystack Callback URL)
                        </span>
                        <code className="block break-all font-mono text-xs text-foreground">
                          {callbackUrl}
                        </code>
                      </div>
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        className="shrink-0"
                        onClick={() => void handleCopyUrl(callbackUrl, "Paystack Callback URL")}
                      >
                        {copiedUrl === callbackUrl ? (
                          <Check className="h-3.5 w-3.5 text-electric" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedUrl === callbackUrl ? "Copied" : "Copy Callback"}
                      </Button>
                    </div>

                    <div className="flex flex-col gap-2 border-t border-glass-border/50 pt-2 sm:flex-row sm:items-center sm:justify-between">
                      <div className="min-w-0">
                        <span className="block text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                          Webhook URL (Paste in Paystack Webhook URL)
                        </span>
                        <code className="block break-all font-mono text-xs text-foreground">
                          {webhookUrl}
                        </code>
                      </div>
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        className="shrink-0"
                        onClick={() => void handleCopyUrl(webhookUrl, "Paystack Webhook URL")}
                      >
                        {copiedUrl === webhookUrl ? (
                          <Check className="h-3.5 w-3.5 text-electric" />
                        ) : (
                          <Copy className="h-3.5 w-3.5" />
                        )}
                        {copiedUrl === webhookUrl ? "Copied" : "Copy Webhook"}
                      </Button>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          <form onSubmit={handleSave} className="mt-6 space-y-6">
            {/* Currency + Callback Override */}
            <div className="grid gap-4 md:grid-cols-2">
              <div className="space-y-2 rounded-2xl border border-glass-border p-5">
                <Label htmlFor="admin-paystack-currency">
                  Paystack Currency ({data.currencySource})
                </Label>
                <select
                  id="admin-paystack-currency"
                  value={currency}
                  onChange={(e) => setCurrency(e.target.value as SupportedCurrency)}
                  className="flex h-11 w-full rounded-xl border border-glass-border bg-[#0e091f] px-3 text-sm text-foreground focus-visible:border-electric focus-visible:outline-none"
                >
                  {SUPPORTED_CURRENCIES.map((cur) => (
                    <option key={cur} value={cur}>
                      {cur}
                    </option>
                  ))}
                </select>
                <p className="text-xs text-muted-foreground">
                  Must match the currency enabled on your Paystack merchant account (Nigeria ={" "}
                  <code>NGN</code>, Ghana = <code>GHS</code>, Kenya = <code>KES</code>, South Africa
                  = <code>ZAR</code>, International USD = <code>USD</code>).
                </p>
              </div>

              <div className="space-y-2 rounded-2xl border border-glass-border p-5">
                <Label htmlFor="admin-paystack-callback-override">
                  Custom Callback URL Override (Optional)
                </Label>
                <Input
                  id="admin-paystack-callback-override"
                  type="url"
                  value={callbackUrlOverride}
                  onChange={(e) => setCallbackUrlOverride(e.target.value)}
                  placeholder={data.callbackUrls.unifiedCallbackUrl}
                />
                <p className="text-xs text-muted-foreground">
                  Leave blank to automatically send{" "}
                  <code className="text-foreground">&lt;origin&gt;{PAYSTACK_CALLBACK_PATH}</code>{" "}
                  per transaction.
                </p>
              </div>
            </div>

            {/* Enabled Checkout Payment Methods */}
            <div className="space-y-3 rounded-2xl border border-glass-border p-5">
              <p className="text-xs font-bold uppercase tracking-[0.2em] text-electric">
                Enabled Paystack Checkout Methods
              </p>
              <div className="grid gap-3 sm:grid-cols-2">
                {ALL_ACTIVE_PAYMENT_METHOD_IDS.map((methodId) => {
                  const meta = METHOD_LABELS[methodId];
                  const checked = enabledMethods.includes(methodId);
                  return (
                    <label
                      key={methodId}
                      className="flex cursor-pointer items-start gap-3 rounded-xl border border-glass-border/80 bg-white/[0.02] p-3.5"
                    >
                      <input
                        type="checkbox"
                        checked={checked}
                        onChange={() => toggleMethod(methodId)}
                        className="mt-1 h-4 w-4 accent-purple-500"
                      />
                      <div>
                        <span className="block text-sm font-semibold text-foreground">
                          {meta.title}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          {meta.description}
                        </span>
                      </div>
                    </label>
                  );
                })}
              </div>
            </div>

            {/* Write-Only Secret & Public Keys + Merchant IDs */}
            <div className="space-y-4 rounded-2xl border border-glass-border p-5">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="flex items-center gap-2 text-xs font-bold uppercase tracking-[0.2em] text-electric">
                  <KeyRound className="h-4 w-4" /> Paystack Keys &amp; Merchant Credentials
                </h3>
                <span className="text-xs text-muted-foreground">
                  Mode:{" "}
                  <strong className="text-foreground">
                    {data.isTestMode ? "Test Mode (sk_test_)" : "Live Mode (sk_live_)"}
                  </strong>{" "}
                  · Storage:{" "}
                  <strong className="text-foreground">
                    {data.persistenceMode === "firestore"
                      ? "Encrypted Server Vault"
                      : "Server Runtime"}
                  </strong>
                </span>
              </div>

              <div className="grid gap-4 md:grid-cols-2">
                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="admin-paystack-secret-key">
                      Paystack Secret Key (Write-Only)
                    </Label>
                    <span className="text-xs text-muted-foreground">
                      {data.secretKeyConfigured
                        ? `${data.secretKeySource}: ${data.secretKeyMasked ?? "set"}`
                        : "Not set"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="admin-paystack-secret-key"
                      type="password"
                      autoComplete="new-password"
                      value={secretKeyInput}
                      onChange={(e) => setSecretKeyInput(e.target.value)}
                      placeholder="sk_test_... or sk_live_..."
                    />
                    {data.secretKeySource === "admin_store" && (
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        onClick={() => void handleClearStoredKey("secret")}
                        disabled={saving}
                        aria-label="Clear stored Paystack secret key"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <Label htmlFor="admin-paystack-public-key">Paystack Public Key</Label>
                    <span className="text-xs text-muted-foreground">
                      {data.publicKeyConfigured
                        ? `${data.publicKeySource}: ${data.publicKey?.slice(0, 12)}…`
                        : "Not set"}
                    </span>
                  </div>
                  <div className="flex gap-2">
                    <Input
                      id="admin-paystack-public-key"
                      type="text"
                      value={publicKeyInput}
                      onChange={(e) => setPublicKeyInput(e.target.value)}
                      placeholder={data.publicKey || "pk_test_... or pk_live_..."}
                    />
                    {data.publicKeySource === "admin_store" && (
                      <Button
                        type="button"
                        variant="glass"
                        size="sm"
                        onClick={() => void handleClearStoredKey("public")}
                        disabled={saving}
                        aria-label="Clear stored Paystack public key"
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    )}
                  </div>
                </div>

                <div className="space-y-2">
                  <Label htmlFor="admin-paystack-merchant-id">
                    Paystack Merchant ID (Optional · Google Pay)
                  </Label>
                  <Input
                    id="admin-paystack-merchant-id"
                    type="text"
                    value={paystackMerchantId}
                    onChange={(e) => setPaystackMerchantId(e.target.value)}
                    placeholder="Paystack merchant / integration ID"
                  />
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div className="space-y-2">
                    <Label htmlFor="admin-gpay-merchant-id">Google Pay Merchant ID</Label>
                    <Input
                      id="admin-gpay-merchant-id"
                      type="text"
                      value={googlePayMerchantId}
                      onChange={(e) => setGooglePayMerchantId(e.target.value)}
                      placeholder="BCR2DN..."
                    />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="admin-gpay-env">Google Pay Env</Label>
                    <select
                      id="admin-gpay-env"
                      value={googlePayEnvironment}
                      onChange={(e) =>
                        setGooglePayEnvironment(
                          e.target.value === "PRODUCTION" ? "PRODUCTION" : "TEST",
                        )
                      }
                      className="flex h-11 w-full rounded-xl border border-glass-border bg-[#0e091f] px-3 text-sm text-foreground focus-visible:border-electric focus-visible:outline-none"
                    >
                      <option value="TEST">TEST</option>
                      <option value="PRODUCTION">PRODUCTION</option>
                    </select>
                  </div>
                </div>
              </div>
            </div>

            {testResult && (
              <div
                className={
                  testResult.ok
                    ? "flex items-start gap-2.5 rounded-2xl border border-electric/50 bg-electric/10 p-4 text-xs text-foreground"
                    : "flex items-start gap-2.5 rounded-2xl border border-destructive/50 bg-destructive/10 p-4 text-xs text-destructive"
                }
              >
                {testResult.ok ? (
                  <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-electric" />
                ) : (
                  <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                )}
                <span>{testResult.message}</span>
              </div>
            )}

            <div className="flex flex-col gap-3 sm:flex-row">
              <Button
                type="submit"
                variant="neon"
                size="xl"
                disabled={saving}
                className="w-full sm:w-auto"
              >
                <Save className="h-4 w-4" />
                {saving ? "Saving Paystack Settings…" : "Save Paystack Settings"}
              </Button>
              <Button
                type="button"
                variant="glass"
                size="xl"
                disabled={testing || saving}
                onClick={() => void handleTestConnection()}
                className="w-full sm:w-auto"
              >
                <RefreshCw className={testing ? "h-4 w-4 animate-spin" : "h-4 w-4"} />
                {testing ? "Testing Paystack API…" : "Test Paystack Connection"}
              </Button>
            </div>
          </form>
        </>
      ) : null}
    </div>
  );
}
