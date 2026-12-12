import React, { useState } from 'react';
import {
  Bell,
  ExternalLink,
  Link2,
  Plus,
  ShoppingBag,
  Trash2,
} from 'lucide-react';
import { api } from '../api';
import {
  formatINR,
  WISHLIST_STATUS_META,
  type Outfit,
  type WishlistItem,
  type WishlistStatus,
} from '../types';

interface WishlistViewProps {
  items: WishlistItem[];
  outfits: Outfit[];
  onRefresh: () => Promise<void>;
  onOpenOutfit: (outfitId: string) => void;
}

export const WishlistView: React.FC<WishlistViewProps> = ({
  items,
  outfits,
  onRefresh,
  onOpenOutfit,
}) => {
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [showManual, setShowManual] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Manual URL add
  const [mTitle, setMTitle] = useState('');
  const [mRetailer, setMRetailer] = useState('Myntra');
  const [mUrl, setMUrl] = useState('');
  const [mPrice, setMPrice] = useState('');
  const [mTargetPrice, setMTargetPrice] = useState('');
  const [mStatus, setMStatus] = useState<WishlistStatus>('want_to_buy');
  const [mOutfitIds, setMOutfitIds] = useState<string[]>([]);

  // Inline target price / purchase edit
  const [editingTargetId, setEditingTargetId] = useState<string | null>(null);
  const [targetDraft, setTargetDraft] = useState('');
  const [priceDraft, setPriceDraft] = useState('');

  const [purchaseModal, setPurchaseModal] = useState<{
    item: WishlistItem;
    amount: string;
  } | null>(null);

  const filtered =
    statusFilter === 'all' ? items : items.filter((w) => w.status === statusFilter);

  const handleManualAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim() || !mUrl.trim()) return;
    setBusyId('manual');
    setError(null);
    try {
      await api.addManualProduct({
        title: mTitle.trim(),
        retailer: mRetailer.trim() || 'Custom retailer',
        url: mUrl.trim(),
        price_inr: mPrice.trim() ? Number(mPrice) : null,
        target_price_inr: mTargetPrice.trim() ? Number(mTargetPrice) : null,
        status: mStatus,
        outfit_ids: mOutfitIds,
      });
      setMTitle('');
      setMUrl('');
      setMPrice('');
      setMTargetPrice('');
      setMOutfitIds([]);
      setShowManual(false);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save manual product.');
    } finally {
      setBusyId(null);
    }
  };

  const handleStatusChange = async (item: WishlistItem, status: WishlistStatus) => {
    if (status === 'purchased') {
      setPurchaseModal({
        item,
        amount:
          item.purchase?.recorded_amount_inr !== undefined
            ? String(item.purchase.recorded_amount_inr)
            : item.product.price_inr !== null && item.product.price_inr !== undefined
            ? String(item.product.price_inr)
            : '',
      });
      return;
    }
    setBusyId(item.id);
    setError(null);
    try {
      await api.updateWishlistItem(item.id, { status });
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update status.');
    } finally {
      setBusyId(null);
    }
  };

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchaseModal) return;
    setBusyId(purchaseModal.item.id);
    try {
      const amt = purchaseModal.amount.trim() ? Number(purchaseModal.amount) : 0;
      await api.updateWishlistItem(purchaseModal.item.id, {
        status: 'purchased',
        recorded_amount_inr: Number.isNaN(amt) ? 0 : amt,
      });
      setPurchaseModal(null);
      await onRefresh();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to confirm purchase.');
    } finally {
      setBusyId(null);
    }
  };

  const toggleOutfitLink = async (item: WishlistItem, outfitId: string) => {
    const current = item.linked_outfits.map((o) => o.id);
    const next = current.includes(outfitId)
      ? current.filter((id) => id !== outfitId)
      : [...current, outfitId];
    setBusyId(item.id);
    try {
      await api.updateWishlistItem(item.id, { outfit_ids: next });
      await onRefresh();
    } finally {
      setBusyId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-headline text-[32px] leading-tight text-[#392B51]">Wishlist</h1>
          <p className="mt-1 text-sm font-medium text-[#675881]">
            Track products across outfits or standalone. One product reused across looks keeps a single purchase record.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setShowManual((v) => !v)}
          className="inline-flex items-center gap-1.5 rounded-full bg-[#675788] px-4 py-2 text-xs font-semibold text-[#FDF7FF] hover:opacity-90"
        >
          <Plus className="h-4 w-4" />
          Add product by URL
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-[#7A2E45]/25 bg-[#7A2E45]/8 px-4 py-3 text-xs text-[#7A2E45]">
          {error}
        </div>
      )}

      {showManual && (
        <form
          onSubmit={handleManualAdd}
          className="space-y-4 rounded-2xl border border-[#4E3E66]/25 bg-white p-5"
        >
          <h3 className="text-sm font-semibold text-[#1B1917]">
            Add a product manually using URL & details
          </h3>
          <div className="grid gap-3 sm:grid-cols-3">
            <input
              required
              value={mTitle}
              onChange={(e) => setMTitle(e.target.value)}
              placeholder="Product title"
              className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none sm:col-span-2"
            />
            <input
              required
              value={mRetailer}
              onChange={(e) => setMRetailer(e.target.value)}
              placeholder="Retailer (Myntra, AJIO...)"
              className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
            />
            <input
              required
              value={mUrl}
              onChange={(e) => setMUrl(e.target.value)}
              placeholder="https://..."
              className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none sm:col-span-3"
            />
            <input
              type="number"
              min={0}
              value={mPrice}
              onChange={(e) => setMPrice(e.target.value)}
              placeholder="Recorded price (₹)"
              className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
            />
            <input
              type="number"
              min={0}
              value={mTargetPrice}
              onChange={(e) => setMTargetPrice(e.target.value)}
              placeholder="Target price alert (₹)"
              className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
            />
            <select
              value={mStatus}
              onChange={(e) => setMStatus(e.target.value as WishlistStatus)}
              className="rounded-lg border border-[#DCD5CA] bg-white px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
            >
              <option value="want_to_buy">Want to buy</option>
              <option value="already_own">Already own</option>
              <option value="purchased">Purchased</option>
              <option value="looking_for_alternative">Looking for alternative</option>
            </select>
          </div>

          {outfits.length > 0 && (
            <div>
              <span className="mb-1.5 block text-xs font-medium text-[#6E6A65]">
                Associate with outfits (optional)
              </span>
              <div className="flex flex-wrap gap-2">
                {outfits.map((o) => {
                  const checked = mOutfitIds.includes(o.id);
                  return (
                    <button
                      key={o.id}
                      type="button"
                      onClick={() =>
                        setMOutfitIds((prev) =>
                          checked ? prev.filter((id) => id !== o.id) : [...prev, o.id]
                        )
                      }
                      className={`rounded-full border px-3 py-1 text-xs font-medium transition ${
                        checked
                          ? 'border-[#4E3E66] bg-[#4E3E66] text-white'
                          : 'border-[#DCD5CA] bg-[#FAF8F5] text-[#1B1917]'
                      }`}
                    >
                      {o.name}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => setShowManual(false)}
              className="rounded-lg border border-[#DCD5CA] px-3.5 py-2 text-xs font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busyId === 'manual'}
              className="rounded-lg bg-[#4E3E66] px-4 py-2 text-xs font-semibold text-white"
            >
              Save to Wishlist
            </button>
          </div>
        </form>
      )}

      {/* Status Tabs */}
      <div className="flex flex-wrap gap-2">
        {(
          [
            ['all', 'All'],
            ['want_to_buy', 'Want to buy'],
            ['already_own', 'Already own'],
            ['purchased', 'Purchased'],
            ['looking_for_alternative', 'Looking for alternative'],
          ] as const
        ).map(([val, label]) => (
          <button
            key={val}
            type="button"
            onClick={() => setStatusFilter(val)}
            className={`rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
              statusFilter === val
                ? 'bg-[#675788] text-[#FDF7FF]'
                : 'border border-[#BCAAD8]/50 bg-white text-[#675881] hover:text-[#392B51]'
            }`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* Wishlist Cards */}
      {filtered.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-[#DCD5CA] bg-white p-12 text-center">
          <ShoppingBag className="mx-auto mb-3 h-7 w-7 text-[#9C958D]" />
          <p className="text-sm font-medium text-[#1B1917]">No items in this view</p>
          <p className="mt-1 text-xs text-[#6E6A65]">
            Search from Discover / Upload or add any retailer URL manually above.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const p = item.product;
            const meta = WISHLIST_STATUS_META[item.status] || WISHLIST_STATUS_META.want_to_buy;
            const isEditingTarget = editingTargetId === item.id;

            return (
              <div
                key={item.id}
                className="rounded-2xl border border-[#E7E2DA] bg-white p-4 transition hover:border-[#D5CEC3]"
              >
                <div className="flex flex-col gap-4 sm:flex-row sm:items-start">
                  <img
                    src={p.image_url || undefined}
                    alt={p.title}
                    className="h-24 w-28 shrink-0 rounded-xl border border-[#EFEAE2] bg-[#FAF8F5] object-contain"
                  />

                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="rounded-md bg-[#4E3E66]/10 px-2 py-0.5 text-[11px] font-medium text-[#4E3E66]">
                        {p.retailer}
                      </span>
                      <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-medium ${meta.badgeClass}`}>
                        {meta.label}
                      </span>
                      {item.price_alert_triggered && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-[#2E6B4E]/30 bg-[#2E6B4E]/10 px-2.5 py-0.5 text-[11px] font-medium text-[#2E6B4E]">
                          <Bell className="h-3 w-3" />
                          Within target price ({formatINR(item.target_price_inr)})
                        </span>
                      )}
                    </div>

                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <h3 className="text-sm font-semibold text-[#1B1917]">{p.title}</h3>
                      <div className="text-right">
                        <span className="text-base font-semibold text-[#1B1917]">
                          {p.price_inr !== null && p.price_inr !== undefined
                            ? formatINR(p.price_inr)
                            : 'Check price'}
                        </span>
                        <span className="ml-1.5 text-[11px] text-[#6E6A65]">
                          ({p.price_status === 'user_entered'
                            ? 'User-entered'
                            : p.price_status === 'unverified_search'
                            ? 'Check retailer'
                            : 'Last-recorded'})
                        </span>
                      </div>
                    </div>

                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-[#6E6A65]">
                      <span>
                        Saved {new Date(item.saved_at).toLocaleDateString('en-IN')}
                      </span>
                      {item.target_price_inr !== null && item.target_price_inr !== undefined && (
                        <span>Target: {formatINR(item.target_price_inr)}</span>
                      )}
                      {item.status === 'purchased' && item.purchase && (
                        <span className="font-medium text-[#1B1917]">
                          Confirmed spent: {formatINR(item.purchase.recorded_amount_inr)}
                        </span>
                      )}
                      <span>
                        Checked {new Date(p.last_checked_at).toLocaleDateString('en-IN')}
                      </span>
                    </div>

                    {/* Linked outfits */}
                    <div className="flex flex-wrap items-center gap-1.5 pt-1">
                      <Link2 className="h-3.5 w-3.5 text-[#6E6A65]" />
                      {item.linked_outfits.length === 0 ? (
                        <span className="text-[11px] text-[#6E6A65]">Standalone item</span>
                      ) : (
                        item.linked_outfits.map((o) => (
                          <button
                            key={o.id}
                            type="button"
                            onClick={() => onOpenOutfit(o.id)}
                            className="rounded-full border border-[#E5DFD6] bg-[#FAF8F5] px-2.5 py-0.5 text-[11px] font-medium text-[#4E3E66] hover:bg-[#EFEAE2]"
                          >
                            {o.name}
                          </button>
                        ))
                      )}
                      {outfits.length > 0 && (
                        <select
                          value=""
                          onChange={(e) => {
                            if (e.target.value) toggleOutfitLink(item, e.target.value);
                          }}
                          className="rounded-md border border-[#DCD5CA] bg-white px-2 py-0.5 text-[11px] text-[#6E6A65]"
                        >
                          <option value="">+ Link / unlink outfit</option>
                          {outfits.map((o) => {
                            const linked = item.linked_outfits.some((lo) => lo.id === o.id);
                            return (
                              <option key={o.id} value={o.id}>
                                {linked ? `Unlink: ${o.name}` : `Link: ${o.name}`}
                              </option>
                            );
                          })}
                        </select>
                      )}
                    </div>

                    {isEditingTarget && (
                      <div className="flex flex-wrap items-end gap-2 rounded-xl border border-[#E5DFD6] bg-[#FAF8F5] p-3">
                        <div>
                          <label className="mb-1 block text-[11px] text-[#6E6A65]">
                            Recorded price (₹)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={priceDraft}
                            onChange={(e) => setPriceDraft(e.target.value)}
                            className="w-32 rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <div>
                          <label className="mb-1 block text-[11px] text-[#6E6A65]">
                            Target price (₹)
                          </label>
                          <input
                            type="number"
                            min={0}
                            value={targetDraft}
                            onChange={(e) => setTargetDraft(e.target.value)}
                            className="w-32 rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={async () => {
                            await api.updateWishlistItem(item.id, {
                              price_inr: priceDraft.trim() ? Number(priceDraft) : undefined,
                              target_price_inr: targetDraft.trim()
                                ? Number(targetDraft)
                                : undefined,
                              clear_target_price: !targetDraft.trim(),
                            });
                            setEditingTargetId(null);
                            await onRefresh();
                          }}
                          className="rounded-lg bg-[#4E3E66] px-3 py-1.5 text-xs font-medium text-white"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingTargetId(null)}
                          className="rounded-lg border border-[#DCD5CA] bg-white px-3 py-1.5 text-xs"
                        >
                          Cancel
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Controls */}
                  <div className="flex shrink-0 flex-wrap items-center gap-2 sm:flex-col sm:items-end">
                    <select
                      disabled={busyId === item.id}
                      value={item.status}
                      onChange={(e) =>
                        handleStatusChange(item, e.target.value as WishlistStatus)
                      }
                      className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs font-medium text-[#1B1917]"
                    >
                      <option value="want_to_buy">Want to buy</option>
                      <option value="already_own">Already own</option>
                      <option value="purchased">Purchased</option>
                      <option value="looking_for_alternative">Looking for alternative</option>
                    </select>

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          setEditingTargetId(item.id);
                          setPriceDraft(
                            p.price_inr !== null && p.price_inr !== undefined
                              ? String(p.price_inr)
                              : ''
                          );
                          setTargetDraft(
                            item.target_price_inr !== null && item.target_price_inr !== undefined
                              ? String(item.target_price_inr)
                              : ''
                          );
                        }}
                        className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1B1917] hover:bg-[#F3EFE8]"
                      >
                        Edit price
                      </button>
                      <a
                        href={p.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex items-center gap-1 rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-[11px] font-medium text-[#1B1917] hover:bg-[#F3EFE8]"
                        title="Opens retailer page. Never auto-marks purchased."
                      >
                        Visit
                        <ExternalLink className="h-3 w-3" />
                      </a>
                      <button
                        type="button"
                        onClick={async () => {
                          await api.deleteWishlistItem(item.id);
                          await onRefresh();
                        }}
                        title="Remove from wishlist"
                        className="rounded-lg border border-[#7A2E45]/25 p-1.5 text-[#7A2E45] hover:bg-[#7A2E45]/8"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {purchaseModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1917]/50 p-4">
          <form
            onSubmit={handleConfirmPurchase}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#E5DFD6] bg-white p-5 shadow-xl"
          >
            <h3 className="text-sm font-semibold text-[#1B1917]">Record confirmed purchase</h3>
            <p className="text-xs text-[#6E6A65]">
              Confirm the amount spent on{' '}
              <span className="font-medium text-[#1B1917]">
                {purchaseModal.item.product.title}
              </span>
              . One purchase record is shared across all outfits using this product.
            </p>
            <div>
              <label className="mb-1 block text-xs font-medium text-[#6E6A65]">
                Amount paid (₹)
              </label>
              <input
                type="number"
                min={0}
                required
                value={purchaseModal.amount}
                onChange={(e) =>
                  setPurchaseModal({ ...purchaseModal, amount: e.target.value })
                }
                className="w-full rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurchaseModal(null)}
                className="rounded-lg border border-[#DCD5CA] px-3.5 py-1.5 text-xs font-medium"
              >
                Cancel
              </button>
              <button
                type="submit"
                className="rounded-lg bg-[#1B1917] px-4 py-1.5 text-xs font-medium text-white"
              >
                Confirm
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
