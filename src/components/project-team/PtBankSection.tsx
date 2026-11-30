import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Download, RefreshCw, RotateCcw, Send } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  createPtWithdrawal,
  fetchPtBankSummary,
  reconcilePtPayment,
  refundPtPayment,
  updatePtWithdrawalStatus,
} from "@/lib/project-team-client";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

function fmtMoney(minor: number, currency = "NGN") {
  const symbol = currency === "NGN" ? "₦" : `${currency} `;
  return `${symbol}${(minor / 100).toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}

export function PtBankSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "bank", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "bank", "edit");

  const bankQuery = useQuery({
    queryKey: ["pt-bank", user.uid],
    queryFn: () => fetchPtBankSummary(user),
  });

  // Withdrawal form
  const [amountNgn, setAmountNgn] = useState("");
  const [bankName, setBankName] = useState("");
  const [accountName, setAccountName] = useState("");
  const [last4, setLast4] = useState("");
  const [reason, setReason] = useState("");
  const [submittingWd, setSubmittingWd] = useState(false);

  async function handleRequestWithdrawal(e: FormEvent) {
    e.preventDefault();
    const numeric = Number(amountNgn);
    if (!Number.isFinite(numeric) || numeric <= 0) {
      toast.error("Enter a valid positive amount.");
      return;
    }
    setSubmittingWd(true);
    try {
      await createPtWithdrawal(user, {
        amountMinor: Math.round(numeric * 100),
        currency: "NGN",
        destinationBank: bankName.trim(),
        accountName: accountName.trim(),
        accountNumberLast4: last4.trim(),
        reason: reason.trim(),
      });
      toast.success("Withdrawal request recorded.");
      setAmountNgn("");
      setBankName("");
      setAccountName("");
      setLast4("");
      setReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["pt-bank", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["pt-overview", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not submit withdrawal request.");
    } finally {
      setSubmittingWd(false);
    }
  }

  function exportLedgerCsv() {
    const entries = bankQuery.data?.bank.ledgerEntries ?? [];
    const header = [
      "entryId",
      "createdAt",
      "direction",
      "category",
      "currency",
      "amount",
      "reference",
      "status",
      "actorEmail",
      "description",
    ];
    const rows = entries.map((e) => [
      e.entryId,
      e.createdAt,
      e.direction,
      e.category,
      e.currency,
      (e.amountMinor / 100).toFixed(2),
      e.reference,
      e.status,
      e.actorEmail,
      e.description.replace(/"/g, '""'),
    ]);
    const csv = [header.join(","), ...rows.map((r) => r.map((v) => `"${v}"`).join(","))].join("\n");
    const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = `freecity-bank-report-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  if (bankQuery.isPending || !bankQuery.data) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const bank = bankQuery.data.bank;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4 border-b border-slate-800 pb-4">
        <div>
          <h2 className="text-xl font-semibold text-slate-50">Free City Bank &amp; Treasury</h2>
          <p className="mt-1 text-sm text-slate-400">
            Real balances, Paystack verification &amp; reconciliation, refunds, withdrawal requests,
            and financial reports.
          </p>
        </div>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={exportLedgerCsv}
          className="border-slate-700 bg-slate-900 text-xs text-slate-200"
        >
          <Download className="h-3.5 w-3.5" /> Export Financial CSV
        </Button>
      </div>

      {/* Balances */}
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-5">
        {[
          [
            "Available Balance",
            fmtMoney(bank.availableBalanceMinor, bank.currency),
            "text-emerald-400",
          ],
          ["Total Revenue", fmtMoney(bank.totalRevenueMinor, bank.currency), "text-slate-100"],
          ["Incoming", fmtMoney(bank.incomingMinor, bank.currency), "text-cyan-300"],
          [
            "Outgoing (Refunds/Withdrawals)",
            fmtMoney(bank.outgoingMinor, bank.currency),
            "text-amber-300",
          ],
          [
            "Pending Payments",
            fmtMoney(bank.pendingPaymentsMinor, bank.currency),
            "text-slate-300",
          ],
        ].map(([label, val, color]) => (
          <div key={label} className="rounded-xl border border-slate-800 bg-[#0f1623] p-4">
            <p className="text-xs text-slate-400">{label}</p>
            <p className={`mt-1.5 font-mono text-lg font-semibold tabular-nums ${color}`}>{val}</p>
          </div>
        ))}
      </div>

      {/* Paystack Transactions & Reconciliation */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-4">
        <h3 className="text-sm font-semibold text-slate-100">
          Paystack Transactions &amp; Payment Verification ({bank.transactions.length})
        </h3>
        {bank.transactions.length === 0 ? (
          <p className="text-xs text-slate-400">No Paystack transactions recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[840px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2 pr-3">Member</th>
                  <th className="py-2 pr-3">Product</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Status</th>
                  <th className="py-2 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/80">
                {bank.transactions.map((tx) => (
                  <tr key={tx.reference}>
                    <td className="py-2.5 pr-3 font-mono text-slate-300">{tx.reference}</td>
                    <td className="py-2.5 pr-3 text-slate-200">{tx.userEmail}</td>
                    <td className="py-2.5 pr-3 text-slate-300">{tx.productName}</td>
                    <td className="py-2.5 pr-3 font-mono text-slate-100 tabular-nums">
                      {fmtMoney(tx.amountMinor, tx.currency)}
                    </td>
                    <td className="py-2.5 pr-3 font-mono uppercase">
                      <span
                        className={
                          tx.status === "success"
                            ? "text-emerald-400"
                            : tx.status === "refunded"
                              ? "text-amber-400"
                              : "text-slate-300"
                        }
                      >
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-2.5 text-right space-x-1.5">
                      {canEdit && tx.status === "pending" && (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="h-7 border-slate-700 text-xs"
                          onClick={async () => {
                            try {
                              await reconcilePtPayment(user, tx.reference);
                              toast.success("Transaction verified & reconciled.");
                              await queryClient.invalidateQueries({
                                queryKey: ["pt-bank", user.uid],
                              });
                            } catch (err) {
                              toast.error(
                                err instanceof Error ? err.message : "Reconciliation failed.",
                              );
                            }
                          }}
                        >
                          <RefreshCw className="h-3 w-3" /> Verify
                        </Button>
                      )}
                      {canEdit && tx.status === "success" && (
                        <Button
                          type="button"
                          variant="destructive"
                          size="sm"
                          className="h-7 text-xs"
                          onClick={async () => {
                            try {
                              await refundPtPayment(user, tx.reference, {
                                reason: "Issued via Free City Bank treasury",
                              });
                              toast.success("Refund initiated.");
                              await queryClient.invalidateQueries({
                                queryKey: ["pt-bank", user.uid],
                              });
                            } catch (err) {
                              toast.error(err instanceof Error ? err.message : "Refund failed.");
                            }
                          }}
                        >
                          <RotateCcw className="h-3 w-3" /> Refund
                        </Button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Withdrawals */}
      <div className="grid gap-6 lg:grid-cols-5">
        {canCreate && (
          <form
            onSubmit={handleRequestWithdrawal}
            className="space-y-3 rounded-xl border border-slate-800 bg-[#0f1623] p-5 lg:col-span-2"
          >
            <h3 className="text-sm font-semibold text-slate-100">Request Withdrawal</h3>
            <Input
              type="number"
              min="1"
              step="0.01"
              placeholder="Amount (NGN)"
              value={amountNgn}
              onChange={(e) => setAmountNgn(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Input
              placeholder="Destination Bank / Channel"
              value={bankName}
              onChange={(e) => setBankName(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Input
              placeholder="Account Name"
              value={accountName}
              onChange={(e) => setAccountName(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Input
              placeholder="Account Last 4 Digits"
              maxLength={4}
              value={last4}
              onChange={(e) => setLast4(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Input
              placeholder="Reason / Payout Description"
              value={reason}
              onChange={(e) => setReason(e.target.value)}
              className="border-slate-700 bg-slate-900 text-xs"
              required
            />
            <Button
              type="submit"
              disabled={submittingWd}
              className="w-full bg-emerald-600 text-xs text-white hover:bg-emerald-500"
            >
              <Send className="h-3.5 w-3.5" />{" "}
              {submittingWd ? "Submitting…" : "Submit Withdrawal Request"}
            </Button>
          </form>
        )}

        <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 lg:col-span-3 space-y-3">
          <h3 className="text-sm font-semibold text-slate-100">
            Withdrawal Requests ({bank.withdrawals.length})
          </h3>
          {bank.withdrawals.length === 0 ? (
            <p className="text-xs text-slate-400">No withdrawal requests submitted yet.</p>
          ) : (
            <div className="space-y-2.5 text-xs">
              {bank.withdrawals.map((wd) => (
                <div
                  key={wd.withdrawalId}
                  className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-slate-800 bg-slate-900/70 p-3"
                >
                  <div>
                    <p className="font-mono font-semibold text-slate-100 tabular-nums">
                      {fmtMoney(wd.amountMinor, wd.currency)} · {wd.destinationBank} (
                      {wd.accountNumberMasked})
                    </p>
                    <p className="text-slate-400">
                      {wd.accountName} · {wd.reason} · Ref: {wd.reference}
                    </p>
                    <p className="font-mono text-[11px] uppercase text-cyan-300">
                      Status: {wd.status}
                    </p>
                  </div>
                  {canEdit && wd.status === "pending" && (
                    <div className="flex gap-1.5">
                      <Button
                        type="button"
                        size="sm"
                        className="h-7 bg-emerald-600 text-xs"
                        onClick={async () => {
                          await updatePtWithdrawalStatus(user, wd.withdrawalId, "paid");
                          await queryClient.invalidateQueries({ queryKey: ["pt-bank", user.uid] });
                          toast.success("Marked withdrawal paid.");
                        }}
                      >
                        Mark Paid
                      </Button>
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={async () => {
                          await updatePtWithdrawalStatus(user, wd.withdrawalId, "rejected");
                          await queryClient.invalidateQueries({ queryKey: ["pt-bank", user.uid] });
                          toast.success("Rejected withdrawal.");
                        }}
                      >
                        Reject
                      </Button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </div>

      {/* Unified Ledger */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">
          Incoming &amp; Outgoing Transaction Ledger ({bank.ledgerEntries.length})
        </h3>
        {bank.ledgerEntries.length === 0 ? (
          <p className="text-xs text-slate-400">No ledger movements recorded yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] border-collapse text-left text-xs">
              <thead>
                <tr className="border-b border-slate-800 text-[11px] uppercase text-slate-400">
                  <th className="py-2 pr-3">Date</th>
                  <th className="py-2 pr-3">Direction</th>
                  <th className="py-2 pr-3">Category</th>
                  <th className="py-2 pr-3">Amount</th>
                  <th className="py-2 pr-3">Reference</th>
                  <th className="py-2">Description</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800/70">
                {bank.ledgerEntries.slice(0, 40).map((entry) => (
                  <tr key={entry.entryId}>
                    <td className="py-2 pr-3 font-mono text-slate-400 tabular-nums whitespace-nowrap">
                      {new Date(entry.createdAt).toLocaleString()}
                    </td>
                    <td
                      className={`py-2 pr-3 font-mono uppercase ${entry.direction === "incoming" ? "text-emerald-400" : "text-amber-400"}`}
                    >
                      {entry.direction}
                    </td>
                    <td className="py-2 pr-3 font-mono uppercase text-slate-300">
                      {entry.category}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-100 tabular-nums">
                      {fmtMoney(entry.amountMinor, entry.currency)}
                    </td>
                    <td className="py-2 pr-3 font-mono text-slate-400">{entry.reference}</td>
                    <td className="py-2 text-slate-300">{entry.description}</td>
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
