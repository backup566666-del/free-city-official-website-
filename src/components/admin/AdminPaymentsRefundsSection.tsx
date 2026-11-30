import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { CreditCard, FileText, RotateCcw, Search } from "lucide-react";
import { useMemo, useState } from "react";
import { toast } from "sonner";
import { ReceiptViewerModal } from "@/components/payments/ReceiptViewerModal";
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
import { hasAdminPermission, type AdminCallerContext } from "@/lib/admin";
import { fetchAdminPaymentsLedger, initiatePaystackRefundClient } from "@/lib/admin-client";
import { formatFirestoreDate } from "@/lib/firebase";
import { formatPriceMinor, type PaymentTransactionSummary } from "@/lib/payments";

export function AdminPaymentsRefundsSection({
  user,
  caller,
}: {
  user: User;
  caller: AdminCallerContext;
}) {
  const queryClient = useQueryClient();
  const canRefund = hasAdminPermission(caller.permissions, "payments.refund");

  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("all");
  const [receiptOpen, setReceiptOpen] = useState(false);
  const [receiptRef, setReceiptRef] = useState<string | null>(null);

  const [refundTx, setRefundTx] = useState<PaymentTransactionSummary | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [refunding, setRefunding] = useState(false);

  const ledgerQuery = useQuery({
    queryKey: ["admin-payments-ledger", user.uid],
    queryFn: () => fetchAdminPaymentsLedger(user),
  });

  const transactions = useMemo(() => ledgerQuery.data?.transactions ?? [], [ledgerQuery.data]);
  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    return transactions.filter((tx) => {
      if (statusFilter !== "all" && tx.status !== statusFilter) return false;
      if (!q) return true;
      return [
        tx.reference,
        tx.email,
        tx.freeCityPlayerId ?? "",
        tx.inGameAccountId ?? "",
        tx.packageName ?? "",
      ].some((v) => v.toLowerCase().includes(q));
    });
  }, [transactions, search, statusFilter]);

  async function confirmRefund() {
    if (!refundTx || !refundReason.trim()) {
      toast.error("Please provide a refund reason.");
      return;
    }
    setRefunding(true);
    try {
      const res = await initiatePaystackRefundClient(user, refundTx.reference, {
        reason: refundReason.trim(),
      });
      toast.success(res.providerMessage || `Refund initiated for ${refundTx.reference}.`);
      setRefundTx(null);
      setRefundReason("");
      await Promise.all([
        queryClient.invalidateQueries({ queryKey: ["admin-payments-ledger", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["admin-topups", user.uid] }),
        queryClient.invalidateQueries({ queryKey: ["admin-audit-logs", user.uid] }),
      ]);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not initiate Paystack refund.");
    } finally {
      setRefunding(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="glass-obsidian rounded-2xl border border-white/12 p-5">
        <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <div>
            <h2 className="flex items-center gap-2 font-display text-2xl font-black uppercase tracking-wide">
              <CreditCard className="h-5 w-5 text-gold" /> Payments &amp; Refunds
            </h2>
            <p className="mt-1 text-xs text-muted-foreground">
              Server-verified Paystack transactions, printable receipts, and authorized refund
              initiation.
            </p>
          </div>
          <div className="flex flex-wrap gap-2">
            <div className="relative w-64">
              <Search className="pointer-events-none absolute top-3 left-3 h-4 w-4 text-muted-foreground" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Reference, email, FC-ID..."
                className="pl-9"
              />
            </div>
            <select
              aria-label="Filter payment status"
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="h-10 rounded-xl border border-white/15 bg-[#0e091f] px-3 text-xs text-foreground"
            >
              <option value="all">All Statuses</option>
              <option value="successful">Successful</option>
              <option value="pending">Pending</option>
              <option value="failed">Failed</option>
              <option value="refunded">Refunded</option>
            </select>
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-xl border border-white/10">
          <table className="w-full min-w-[860px] border-collapse text-left text-xs">
            <thead>
              <tr className="border-b border-white/10 bg-white/[0.03] text-[11px] font-bold uppercase tracking-[0.14em] text-muted-foreground">
                <th className="px-3.5 py-3">Reference</th>
                <th className="px-3.5 py-3">Member &amp; FC-ID</th>
                <th className="px-3.5 py-3">Package</th>
                <th className="px-3.5 py-3">Amount</th>
                <th className="px-3.5 py-3">Status</th>
                <th className="px-3.5 py-3">Date</th>
                <th className="px-3.5 py-3 text-right">Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/10">
              {ledgerQuery.isPending ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    Loading Paystack payment ledger…
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="px-4 py-10 text-center text-muted-foreground">
                    No transactions match the current filter.
                  </td>
                </tr>
              ) : (
                filtered.map((tx) => (
                  <tr key={tx.reference} className="hover:bg-white/[0.02]">
                    <td className="px-3.5 py-3 font-mono font-bold text-electric">
                      {tx.reference}
                    </td>
                    <td className="px-3.5 py-3">
                      <p className="text-foreground">{tx.email}</p>
                      <p className="font-mono text-[11px] text-zinc-400">
                        {tx.freeCityPlayerId ?? tx.inGameAccountId}
                      </p>
                    </td>
                    <td className="px-3.5 py-3 text-foreground">{tx.packageName}</td>
                    <td className="px-3.5 py-3 font-mono font-bold text-amber-300 tabular-nums">
                      {formatPriceMinor(tx.amountMinor, tx.currency)}
                    </td>
                    <td className="px-3.5 py-3 font-mono font-bold uppercase text-foreground">
                      {tx.status}
                    </td>
                    <td className="px-3.5 py-3 font-mono text-zinc-400 tabular-nums">
                      {formatFirestoreDate(tx.createdAt)}
                    </td>
                    <td className="px-3.5 py-3 text-right">
                      <div className="flex justify-end gap-2">
                        <Button
                          type="button"
                          variant="glass"
                          size="sm"
                          onClick={() => {
                            setReceiptRef(tx.reference);
                            setReceiptOpen(true);
                          }}
                        >
                          <FileText className="h-3.5 w-3.5" /> Receipt
                        </Button>
                        {canRefund && tx.status === "successful" && (
                          <Button
                            type="button"
                            variant="destructive"
                            size="sm"
                            onClick={() => {
                              setRefundTx(tx);
                              setRefundReason("");
                            }}
                          >
                            <RotateCcw className="h-3.5 w-3.5" /> Refund
                          </Button>
                        )}
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      <ReceiptViewerModal
        open={receiptOpen}
        onOpenChange={setReceiptOpen}
        user={user}
        reference={receiptRef}
        receiptPathPrefix="/api/admin/payments/receipts"
      />

      <AlertDialog open={Boolean(refundTx)} onOpenChange={(open) => !open && setRefundTx(null)}>
        <AlertDialogContent className="border-white/15 bg-[#0d081c]">
          <AlertDialogHeader>
            <AlertDialogTitle>Confirm Paystack Refund</AlertDialogTitle>
            <AlertDialogDescription>
              Initiate full refund for {refundTx?.reference} (
              {refundTx ? formatPriceMinor(refundTx.amountMinor, refundTx.currency) : ""}) via
              Paystack?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="py-2">
            <Label className="text-[11px] uppercase">Required Refund Reason</Label>
            <Textarea
              rows={2}
              value={refundReason}
              onChange={(e) => setRefundReason(e.target.value)}
              placeholder="Reason recorded in Paystack and immutable audit trail..."
              className="mt-1"
            />
          </div>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction
              disabled={refunding || !refundReason.trim()}
              onClick={() => void confirmRefund()}
            >
              {refunding ? "Refunding…" : "Initiate Paystack Refund"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}
