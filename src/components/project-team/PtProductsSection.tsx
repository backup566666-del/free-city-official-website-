import { useQuery, useQueryClient } from "@tanstack/react-query";
import type { User } from "firebase/auth";
import { Plus, Trash2 } from "lucide-react";
import { useState, type FormEvent } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { deletePtProduct, fetchPtProductsAndSales, savePtProduct } from "@/lib/project-team-client";
import type { StoreProductRecord } from "@/lib/project-team";
import { hasProjectTeamModulePermission, type CallerRbacContext } from "@/lib/rbac";

export function PtProductsSection({ user, rbac }: { user: User; rbac: CallerRbacContext }) {
  const queryClient = useQueryClient();
  const canCreate = hasProjectTeamModulePermission(rbac, "products", "create");
  const canEdit = hasProjectTeamModulePermission(rbac, "products", "edit");
  const canDelete = hasProjectTeamModulePermission(rbac, "products", "delete");

  const productsQuery = useQuery({
    queryKey: ["pt-products", user.uid],
    queryFn: () => fetchPtProductsAndSales(user),
  });

  const [sku, setSku] = useState("");
  const [name, setName] = useState("");
  const [category, setCategory] = useState<StoreProductRecord["category"]>("service");
  const [priceNgn, setPriceNgn] = useState("");
  const [desc, setDesc] = useState("");
  const [saving, setSaving] = useState(false);

  async function handleSaveProduct(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      await savePtProduct(user, {
        sku: sku.trim().toUpperCase(),
        name: name.trim(),
        category,
        priceMinor: Math.max(0, Math.round(Number(priceNgn || 0) * 100)),
        currency: "NGN",
        description: desc.trim(),
        active: true,
      });
      toast.success("Product saved.");
      setSku("");
      setName("");
      setPriceNgn("");
      setDesc("");
      await queryClient.invalidateQueries({ queryKey: ["pt-products", user.uid] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Could not save product.");
    } finally {
      setSaving(false);
    }
  }

  if (productsQuery.isPending || !productsQuery.data) {
    return <div className="h-64 animate-pulse rounded-xl border border-slate-800 bg-[#0f1623]" />;
  }

  const { products, performance, recentSales } = productsQuery.data;

  return (
    <div className="space-y-6">
      <div className="border-b border-slate-800 pb-4">
        <h2 className="text-xl font-semibold text-slate-50">Products &amp; Sales Management</h2>
        <p className="mt-1 text-sm text-slate-400">
          Manage store packages, VIP tiers, custom services, pricing, and verified sales
          performance.
        </p>
      </div>

      {canCreate && (
        <form
          onSubmit={handleSaveProduct}
          className="grid gap-3 rounded-xl border border-slate-800 bg-[#0f1623] p-5 sm:grid-cols-5 text-xs"
        >
          <Input
            placeholder="SKU (e.g. CUSTOM_TAG)"
            value={sku}
            onChange={(e) => setSku(e.target.value)}
            className="border-slate-700 bg-slate-900"
            required
          />
          <Input
            placeholder="Product / Service Name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="border-slate-700 bg-slate-900"
            required
          />
          <select
            value={category}
            onChange={(e) => setCategory(e.target.value as StoreProductRecord["category"])}
            className="h-9 rounded-md border border-slate-700 bg-slate-900 px-3 text-xs"
          >
            <option value="currency_pack">Currency Pack</option>
            <option value="vip_tier">VIP Tier</option>
            <option value="service">Game Service</option>
            <option value="custom">Custom</option>
          </select>
          <Input
            type="number"
            min="0"
            step="1"
            placeholder="Price (NGN)"
            value={priceNgn}
            onChange={(e) => setPriceNgn(e.target.value)}
            className="border-slate-700 bg-slate-900"
            required
          />
          <Button type="submit" disabled={saving} className="bg-emerald-600 text-xs">
            <Plus className="h-3.5 w-3.5" /> Save Product
          </Button>
          <Input
            placeholder="Description..."
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            className="border-slate-700 bg-slate-900 sm:col-span-5"
          />
        </form>
      )}

      {/* Product Catalog */}
      <div className="overflow-x-auto rounded-xl border border-slate-800 bg-[#0f1623]">
        <table className="w-full min-w-[760px] border-collapse text-left text-xs">
          <thead>
            <tr className="border-b border-slate-800 bg-slate-900/60 text-[11px] uppercase text-slate-400">
              <th className="px-4 py-3">SKU</th>
              <th className="px-4 py-3">Product / Service</th>
              <th className="px-4 py-3">Category</th>
              <th className="px-4 py-3">Price</th>
              <th className="px-4 py-3">Units Sold</th>
              <th className="px-4 py-3">Revenue</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/80">
            {products.map((prod) => {
              const perf = performance.find((p) => p.productId === prod.productId);
              return (
                <tr key={prod.productId}>
                  <td className="px-4 py-3 font-mono text-slate-400">{prod.sku}</td>
                  <td className="px-4 py-3">
                    <p className="font-semibold text-slate-100">{prod.name}</p>
                    <p className="text-slate-400">{prod.description}</p>
                  </td>
                  <td className="px-4 py-3 font-mono uppercase text-cyan-300">{prod.category}</td>
                  <td className="px-4 py-3 font-mono text-slate-100 tabular-nums">
                    ₦{(prod.priceMinor / 100).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-slate-200 tabular-nums">
                    {perf?.unitsSold ?? 0}
                  </td>
                  <td className="px-4 py-3 font-mono text-emerald-400 tabular-nums">
                    ₦{((perf?.revenueMinor ?? 0) / 100).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 text-right space-x-1.5">
                    {canEdit && (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 border-slate-700 text-xs"
                        onClick={async () => {
                          await savePtProduct(user, { ...prod, active: !prod.active });
                          await queryClient.invalidateQueries({
                            queryKey: ["pt-products", user.uid],
                          });
                        }}
                      >
                        {prod.active ? "Disable" : "Enable"}
                      </Button>
                    )}
                    {canDelete && (
                      <Button
                        type="button"
                        variant="destructive"
                        size="sm"
                        className="h-7 text-xs"
                        onClick={async () => {
                          await deletePtProduct(user, prod.productId);
                          await queryClient.invalidateQueries({
                            queryKey: ["pt-products", user.uid],
                          });
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      {/* Recent Purchases */}
      <div className="rounded-xl border border-slate-800 bg-[#0f1623] p-5 space-y-3">
        <h3 className="text-sm font-semibold text-slate-100">
          Verified Purchases ({recentSales.length})
        </h3>
        {recentSales.length === 0 ? (
          <p className="text-xs text-slate-400">No store purchases completed yet.</p>
        ) : (
          <div className="space-y-2 text-xs">
            {recentSales.slice(0, 15).map((tx) => (
              <div
                key={tx.reference}
                className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-800 bg-slate-900/60 px-3 py-2"
              >
                <div>
                  <span className="font-semibold text-slate-100">{tx.productName}</span> ·{" "}
                  <span className="text-slate-400">{tx.userEmail}</span>
                </div>
                <div className="font-mono text-emerald-400 tabular-nums">
                  ₦{(tx.amountMinor / 100).toLocaleString()} ({tx.status})
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
