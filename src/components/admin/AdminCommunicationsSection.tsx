import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { KeyRound, Mail, Save, Send, Trash2 } from "lucide-react";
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
  hasAdminPermission,
  type AdminCallerContext,
  type CommunicationTemplate,
} from "@/lib/admin";
import {
  fetchCommunicationsHub,
  sendAdminOfficialEmailClient,
  updateEmailTransportConfigClient,
  upsertCommunicationTemplateClient,
} from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";

export function AdminCommunicationsSection({
  user,
  caller,
}: {
  user: User;
  caller: AdminCallerContext;
}) {
  const queryClient = useQueryClient();
  const canSend = hasAdminPermission(caller.permissions, "communications.send");
  const canEditCredentials =
    caller.isDesignatedOwner === true &&
    hasAdminPermission(caller.permissions, "communications.credentials");

  // Write-only secret fields (never prefilled)
  const [gmailFromEmail, setGmailFromEmail] = useState("");
  const [gmailClientId, setGmailClientId] = useState("");
  const [gmailClientSecret, setGmailClientSecret] = useState("");
  const [gmailRefreshToken, setGmailRefreshToken] = useState("");
  const [resendApiKey, setResendApiKey] = useState("");
  const [webhookUrl, setWebhookUrl] = useState("");
  const [savingCreds, setSavingCreds] = useState(false);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);

  // Template editor
  const [selectedTemplateId, setSelectedTemplateId] = useState("");
  const [tplName, setTplName] = useState("");
  const [tplCategory, setTplCategory] = useState<CommunicationTemplate["category"]>("announcement");
  const [tplSubject, setTplSubject] = useState("");
  const [tplBody, setTplBody] = useState("");
  const [savingTpl, setSavingTpl] = useState(false);

  // Direct email composer
  const [toEmail, setToEmail] = useState("");
  const [recipientUid, setRecipientUid] = useState("");
  const [sendCategory, setSendCategory] = useState("announcement");
  const [sendSubject, setSendSubject] = useState("");
  const [sendBody, setSendBody] = useState("");
  const [sendConfirmOpen, setSendConfirmOpen] = useState(false);
  const [sendingEmail, setSendingEmail] = useState(false);

  const hubQuery = useQuery({
    queryKey: ["admin-communications", user.uid],
    queryFn: () => fetchCommunicationsHub(user),
  });

  const transport = hubQuery.data?.transport;
  const templates = hubQuery.data?.templates ?? [];
  const logs = hubQuery.data?.logs ?? [];

  async function refreshComms() {
    await Promise.all([
      queryClient.invalidateQueries({ queryKey: ["admin-communications", user.uid] }),
      queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
    ]);
  }

  async function handleSaveCredentials(event: FormEvent) {
    event.preventDefault();
    setSavingCreds(true);
    try {
      await updateEmailTransportConfigClient(user, {
        ...(gmailFromEmail.trim() ? { gmailFromEmail: gmailFromEmail.trim() } : {}),
        ...(gmailClientId.trim() ? { gmailClientId: gmailClientId.trim() } : {}),
        ...(gmailClientSecret.trim() ? { gmailClientSecret: gmailClientSecret.trim() } : {}),
        ...(gmailRefreshToken.trim() ? { gmailRefreshToken: gmailRefreshToken.trim() } : {}),
        ...(resendApiKey.trim() ? { resendApiKey: resendApiKey.trim() } : {}),
        ...(webhookUrl.trim() ? { webhookUrl: webhookUrl.trim() } : {}),
      });
      toast.success("Updated official email transport settings securely.");
      setGmailClientId("");
      setGmailClientSecret("");
      setGmailRefreshToken("");
      setResendApiKey("");
      setWebhookUrl("");
      await refreshComms();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save email credentials.");
    } finally {
      setSavingCreds(false);
    }
  }

  async function handleClearGmailSecrets() {
    setSavingCreds(true);
    try {
      await updateEmailTransportConfigClient(user, { clearGmailSecrets: true });
      toast.success("Cleared saved Gmail credential overrides.");
      setClearConfirmOpen(false);
      await refreshComms();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not clear Gmail overrides.");
    } finally {
      setSavingCreds(false);
    }
  }

  function loadTemplate(tpl: CommunicationTemplate) {
    setSelectedTemplateId(tpl.templateId);
    setTplName(tpl.name);
    setTplCategory(tpl.category);
    setTplSubject(tpl.subject);
    setTplBody(tpl.bodyText);
    setSendCategory(tpl.category);
    setSendSubject(tpl.subject);
    setSendBody(tpl.bodyText);
  }

  async function handleSaveTemplate(event: FormEvent) {
    event.preventDefault();
    setSavingTpl(true);
    try {
      await upsertCommunicationTemplateClient(user, {
        ...(selectedTemplateId ? { templateId: selectedTemplateId } : {}),
        name: tplName.trim(),
        category: tplCategory,
        subject: tplSubject.trim(),
        bodyText: tplBody.trim(),
      });
      toast.success("Saved official communication template.");
      await refreshComms();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save template.");
    } finally {
      setSavingTpl(false);
    }
  }

  async function confirmSendEmail() {
    setSendingEmail(true);
    try {
      const res = await sendAdminOfficialEmailClient(user, {
        toEmail: toEmail.trim(),
        ...(recipientUid.trim() ? { recipientUid: recipientUid.trim() } : {}),
        category: sendCategory,
        subject: sendSubject.trim(),
        bodyText: sendBody.trim(),
      });
      toast.success(res.message || `Dispatched official email to ${toEmail}.`);
      setSendConfirmOpen(false);
      await refreshComms();
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not send official email.");
    } finally {
      setSendingEmail(false);
    }
  }

  return (
    <div className="space-y-5">
      {/* Transport Status */}
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
          <Mail className="h-5 w-5 text-electric" /> Official Communications
        </h2>
        <p className="mt-1 text-xs text-muted-foreground">
          Manage official message templates, dispatch verified Free City member emails, and review
          communication audit logs.
        </p>

        {transport &&
          (canEditCredentials ? (
            <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <p className="text-muted-foreground uppercase">Active Transport</p>
                <p className="mt-1 font-mono text-sm font-bold text-gold uppercase">
                  {transport.activeProvider}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <p className="text-muted-foreground uppercase">Gmail Service</p>
                <p className="mt-1 font-mono text-sm font-bold text-foreground">
                  {transport.gmailConfigured ? "Configured" : "Not Configured"}
                </p>
                {transport.gmailFromEmail && (
                  <p className="mt-0.5 truncate text-[11px] text-zinc-400">
                    {transport.gmailFromEmail}
                  </p>
                )}
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <p className="text-muted-foreground uppercase">Resend Fallback</p>
                <p className="mt-1 font-mono text-sm font-bold text-foreground">
                  {transport.resendConfigured ? "Configured" : "Not Configured"}
                </p>
              </div>
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <p className="text-muted-foreground uppercase">Secondary Fallback</p>
                <p className="mt-1 font-mono text-sm font-bold text-foreground">
                  {transport.webhookConfigured ? "Configured" : "Not Configured"}
                </p>
              </div>
            </div>
          ) : (
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                <p className="text-muted-foreground uppercase">Email Dispatch Status</p>
                <p className="mt-1 font-mono text-sm font-bold text-electric">
                  {transport.activeProvider !== "none" ? "Ready" : "Unavailable"}
                </p>
              </div>
              {transport.gmailFromEmail && (
                <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3 text-xs">
                  <p className="text-muted-foreground uppercase">Official Sender</p>
                  <p className="mt-1 truncate font-mono text-sm font-bold text-foreground">
                    {transport.gmailFromEmail}
                  </p>
                </div>
              )}
            </div>
          ))}
      </div>

      {/* Write-Only Credentials Form */}
      {canEditCredentials && (
        <form
          onSubmit={handleSaveCredentials}
          className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5"
        >
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
            <h3 className="flex items-center gap-2 font-display text-lg font-extrabold uppercase">
              <KeyRound className="h-4 w-4 text-gold" /> Official Email &amp; Gmail API Credentials
              (Write-Only)
            </h3>
            <Button
              type="button"
              variant="destructive"
              size="sm"
              onClick={() => setClearConfirmOpen(true)}
            >
              <Trash2 className="h-3.5 w-3.5" /> Clear Saved Gmail Secrets
            </Button>
          </div>
          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <Label className="text-[11px] uppercase">Official Sender Email</Label>
              <Input
                type="email"
                value={gmailFromEmail}
                onChange={(e) => setGmailFromEmail(e.target.value)}
                placeholder={transport?.gmailFromEmail ?? "official@freecity.org"}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Gmail OAuth Client ID</Label>
              <Input
                type="password"
                value={gmailClientId}
                onChange={(e) => setGmailClientId(e.target.value)}
                placeholder="Write-only (leave blank to keep)"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Gmail OAuth Client Secret</Label>
              <Input
                type="password"
                value={gmailClientSecret}
                onChange={(e) => setGmailClientSecret(e.target.value)}
                placeholder="Write-only (leave blank to keep)"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Gmail OAuth2 Refresh Token</Label>
              <Input
                type="password"
                value={gmailRefreshToken}
                onChange={(e) => setGmailRefreshToken(e.target.value)}
                placeholder="Write-only refresh token"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Resend API Key (Optional)</Label>
              <Input
                type="password"
                value={resendApiKey}
                onChange={(e) => setResendApiKey(e.target.value)}
                placeholder="re_... (write-only)"
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Email Webhook URL (Optional)</Label>
              <Input
                type="password"
                value={webhookUrl}
                onChange={(e) => setWebhookUrl(e.target.value)}
                placeholder="https://... (write-only)"
                className="mt-1"
              />
            </div>
          </div>
          <Button type="submit" variant="gold" size="sm" disabled={savingCreds}>
            <Save className="h-3.5 w-3.5" />
            {savingCreds ? "Saving Credentials…" : "Save Credential Overrides"}
          </Button>
        </form>
      )}

      {/* Templates & Direct Send */}
      {canSend && (
        <div className="grid gap-5 lg:grid-cols-2">
          <form
            onSubmit={handleSaveTemplate}
            className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5"
          >
            <h3 className="font-display text-lg font-extrabold uppercase">
              Editable Official Templates
            </h3>
            <div className="flex flex-wrap gap-1.5">
              {templates.map((tpl) => (
                <Button
                  key={tpl.templateId}
                  type="button"
                  variant={selectedTemplateId === tpl.templateId ? "gold" : "glass"}
                  size="sm"
                  onClick={() => loadTemplate(tpl)}
                >
                  {tpl.name}
                </Button>
              ))}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <Label className="text-[11px] uppercase">Template Name</Label>
                <Input
                  required
                  value={tplName}
                  onChange={(e) => setTplName(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-[11px] uppercase">Category</Label>
                <select
                  value={tplCategory}
                  onChange={(e) =>
                    setTplCategory(e.target.value as CommunicationTemplate["category"])
                  }
                  className="mt-1 h-10 w-full rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
                >
                  <option value="announcement">Announcement</option>
                  <option value="disciplinary">Disciplinary</option>
                  <option value="receipt">Receipt</option>
                  <option value="appeal">Appeal</option>
                  <option value="citizen">Citizen</option>
                </select>
              </div>
            </div>
            <div>
              <Label className="text-[11px] uppercase">Subject</Label>
              <Input
                required
                value={tplSubject}
                onChange={(e) => setTplSubject(e.target.value)}
                className="mt-1"
              />
            </div>
            <div>
              <Label className="text-[11px] uppercase">Body Text</Label>
              <Textarea
                required
                rows={4}
                value={tplBody}
                onChange={(e) => setTplBody(e.target.value)}
                className="mt-1"
              />
            </div>
            <Button type="submit" variant="glass" size="sm" disabled={savingTpl}>
              <Save className="h-3.5 w-3.5" /> {savingTpl ? "Saving…" : "Save Template"}
            </Button>
          </form>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              setSendConfirmOpen(true);
            }}
            className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5"
          >
            <h3 className="font-display text-lg font-extrabold uppercase">
              Dispatch Official Email
            </h3>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <Label className="text-[11px] uppercase">Recipient Email</Label>
                <Input
                  required
                  type="email"
                  value={toEmail}
                  onChange={(e) => setToEmail(e.target.value)}
                  placeholder="member@example.com"
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-[11px] uppercase">Recipient UID (Optional)</Label>
                <Input
                  value={recipientUid}
                  onChange={(e) => setRecipientUid(e.target.value)}
                  placeholder="Links website notification"
                  className="mt-1"
                />
              </div>
            </div>
            <div className="grid gap-2.5 sm:grid-cols-2">
              <div>
                <Label className="text-[11px] uppercase">Category</Label>
                <Input
                  required
                  value={sendCategory}
                  onChange={(e) => setSendCategory(e.target.value)}
                  className="mt-1"
                />
              </div>
              <div>
                <Label className="text-[11px] uppercase">Subject</Label>
                <Input
                  required
                  value={sendSubject}
                  onChange={(e) => setSendSubject(e.target.value)}
                  className="mt-1"
                />
              </div>
            </div>
            <div>
              <Label className="text-[11px] uppercase">Message Body</Label>
              <Textarea
                required
                rows={4}
                value={sendBody}
                onChange={(e) => setSendBody(e.target.value)}
                className="mt-1"
              />
            </div>
            <Button type="submit" variant="gold" size="sm">
              <Send className="h-3.5 w-3.5" /> Send Official Email
            </Button>
          </form>
        </div>
      )}

      {/* Communication Logs */}
      <div className="glass-obsidian space-y-3 rounded-2xl border border-white/12 p-5">
        <h3 className="font-display text-lg font-extrabold uppercase">
          Official Communication Logs
        </h3>
        {logs.length === 0 ? (
          <p className="text-xs text-muted-foreground">No official emails dispatched yet.</p>
        ) : (
          <div className="overflow-x-auto rounded-xl border border-white/10">
            <table className="w-full min-w-[740px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold uppercase text-muted-foreground">
                  <th className="px-3 py-2.5">Sent At</th>
                  <th className="px-3 py-2.5">Recipient</th>
                  <th className="px-3 py-2.5">Subject</th>
                  <th className="px-3 py-2.5">Transport</th>
                  <th className="px-3 py-2.5">Status</th>
                  <th className="px-3 py-2.5">Sender</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/10">
                {logs.map((log) => (
                  <tr key={log.commId}>
                    <td className="px-3 py-2.5 font-mono text-zinc-400 tabular-nums">
                      {formatFirestoreDate(log.sentAt)}
                    </td>
                    <td className="px-3 py-2.5 text-foreground">{log.recipientEmail}</td>
                    <td className="px-3 py-2.5 text-zinc-200">{log.subject}</td>
                    <td className="px-3 py-2.5 font-mono text-electric">{log.transport}</td>
                    <td className="px-3 py-2.5 font-mono uppercase text-amber-300">{log.status}</td>
                    <td className="px-3 py-2.5 text-zinc-400">{log.sentByEmail}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Confirm Email Send */}
      <AlertDialog open={sendConfirmOpen} onOpenChange={setSendConfirmOpen}>
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Official Email Dispatch</AlertDialogTitle>
            <AlertDialogDescription>
              Send official Free City email &ldquo;{sendSubject}&rdquo; to {toEmail}?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction disabled={sendingEmail} onClick={() => void confirmSendEmail()}>
              {sendingEmail ? "Sending…" : "Send Email"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Confirm Clear Gmail Secrets */}
      <AlertDialog open={clearConfirmOpen} onOpenChange={setClearConfirmOpen}>
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>Clear Saved Gmail Secrets</AlertDialogTitle>
            <AlertDialogDescription>
              Remove stored email credential overrides? Environment fallbacks remain active if
              configured.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={savingCreds}
              onClick={() => void handleClearGmailSecrets()}
            >
              Clear Overrides
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
