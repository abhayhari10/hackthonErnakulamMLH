import React, { useState } from 'react';
import { api, authMediaUrl } from '../api';
import {
  formatINR,
  getOutfitMaxTotal,
  getOutfitMinTotal,
  ITEM_CATEGORIES,
  OUTFIT_CATEGORIES,
  roundUpStep,
  WISHLIST_STATUS_META,
  type BoundingBox,
  type Collection,
  type Outfit,
  type OutfitCategory,
  type OutfitItem,
  type StoreFinding,
  type UploadedImage,
  type WishlistItem,
  type WishlistStatus,
} from '../types';
import { ImageCropModal } from './ImageCropModal';
import { ProductDiscoveryDrawer } from './ProductDiscoveryDrawer';

interface OutfitEditorViewProps {
  outfit: Outfit;
  collections: Collection[];
  allOutfits: Outfit[];
  allUploads: UploadedImage[];
  wishlist: WishlistItem[];
  onBack: () => void;
  onOutfitChanged: (updated: Outfit) => void;
  onOutfitDuplicated: (copy: Outfit) => void;
  onOutfitDeleted: (outfitId: string) => void;
  onWishlistChanged: () => void;
}

export const OutfitEditorView: React.FC<OutfitEditorViewProps> = ({
  outfit,
  collections,
  allOutfits,
  allUploads,
  wishlist,
  onBack,
  onOutfitChanged,
  onOutfitDuplicated,
  onOutfitDeleted,
  onWishlistChanged,
}) => {
  const [roundStep, setRoundStep] = useState<1 | 100 | 500>(100);
  const [editingMeta, setEditingMeta] = useState(false);
  const [nameDraft, setNameDraft] = useState(outfit.name);
  const [catDraft, setCatDraft] = useState<string>(outfit.category || '');
  const [colDraft, setColDraft] = useState<string>(outfit.collection_id || '');
  const [budgetDraft, setBudgetDraft] = useState(
    outfit.budget_inr !== null && outfit.budget_inr !== undefined ? String(outfit.budget_inr) : ''
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [itemForm, setItemForm] = useState({
    category: 'Top',
    label: '',
    color: '',
    pattern: '',
    style: '',
    target_budget_inr: '',
  });

  const [cropTarget, setCropTarget] = useState<
    | { mode: 'existing'; item: OutfitItem; imageUrl: string }
    | { mode: 'new'; imageId: string; imageUrl: string }
    | null
  >(null);
  const [discoveryTarget, setDiscoveryTarget] = useState<OutfitItem | null>(null);

  const [showAddPiece, setShowAddPiece] = useState(false);
  const [newPiece, setNewPiece] = useState({
    category: 'Top',
    label: '',
    color: '',
    pattern: '',
    style: '',
    source_image_id: outfit.primary_image_id || '',
    bbox: null as BoundingBox | null,
  });

  const [showCombineModal, setShowCombineModal] = useState(false);
  const [purchasePrompt, setPurchasePrompt] = useState<{
    wishlistItem: WishlistItem;
    amount: string;
  } | null>(null);

  const bs = outfit.budget_summary;
  const exactTotal = getOutfitMinTotal(outfit);
  const maxTotal = getOutfitMaxTotal(outfit);
  const savingsVsMax = Math.max(0, Math.round(maxTotal - exactTotal));
  const roundedTotal = roundUpStep(exactTotal, roundStep);

  const secondaryImages = Array.from(
    new Map(
      outfit.items
        .filter(
          (it) =>
            it.source_image_id &&
            it.source_image_id !== outfit.primary_image_id &&
            it.source_image_url
        )
        .map((it) => [it.source_image_id!, it.source_image_url!])
    ).entries()
  );

  const handleLockLowest = async () => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.lockLowestBundle(outfit.id);
      onOutfitChanged(updated);
      onWishlistChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not lock lowest bundle.');
    } finally {
      setBusy(false);
    }
  };

  const handleSelectStoreFinding = async (item: OutfitItem, finding: StoreFinding) => {
    setBusy(true);
    setError(null);
    try {
      const currentStatus = item.selected_wishlist_item?.status || 'want_to_buy';
      await api.saveToWishlist({
        product_id: finding.product.id,
        status: currentStatus,
        outfit_ids: [outfit.id],
        outfit_item_id: item.id,
      });
      const refreshed = await api.getOutfit(outfit.id);
      onOutfitChanged(refreshed);
      onWishlistChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not select store option.');
    } finally {
      setBusy(false);
    }
  };

  const saveMeta = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateOutfit(outfit.id, {
        name: nameDraft.trim() || outfit.name,
        category: catDraft ? (catDraft as OutfitCategory) : undefined,
        clear_category: !catDraft,
        collection_id: colDraft || undefined,
        clear_collection: !colDraft,
        budget_inr: budgetDraft.trim() ? Number(budgetDraft) : undefined,
        clear_budget: !budgetDraft.trim(),
      });
      onOutfitChanged(updated);
      setEditingMeta(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to update outfit.');
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicateOutfit = async () => {
    setBusy(true);
    try {
      const copy = await api.duplicateOutfit(outfit.id);
      onOutfitDuplicated(copy);
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteOutfit = async () => {
    if (!window.confirm(`Delete "${outfit.name}" from your fits?`)) return;
    setBusy(true);
    try {
      await api.deleteOutfit(outfit.id);
      onOutfitDeleted(outfit.id);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete outfit.');
      setBusy(false);
    }
  };

  const startEditItem = (item: OutfitItem) => {
    setEditingItemId(item.id);
    setItemForm({
      category: item.category,
      label: item.label,
      color: item.color || '',
      pattern: item.pattern || '',
      style: item.style || '',
      target_budget_inr:
        item.target_budget_inr !== null && item.target_budget_inr !== undefined
          ? String(item.target_budget_inr)
          : '',
    });
  };

  const saveEditItem = async (itemId: string) => {
    setBusy(true);
    setError(null);
    try {
      const updated = await api.updateOutfitItem(outfit.id, itemId, {
        category: itemForm.category,
        label: itemForm.label.trim(),
        color: itemForm.color.trim() || null,
        pattern: itemForm.pattern.trim() || null,
        style: itemForm.style.trim() || null,
        uncertain: itemForm.category === 'Uncertain',
        target_budget_inr: itemForm.target_budget_inr.trim()
          ? Number(itemForm.target_budget_inr)
          : undefined,
        clear_target_budget: !itemForm.target_budget_inr.trim(),
      });
      onOutfitChanged(updated);
      setEditingItemId(null);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save piece.');
    } finally {
      setBusy(false);
    }
  };

  const moveItem = async (index: number, delta: -1 | 1) => {
    const targetIdx = index + delta;
    if (targetIdx < 0 || targetIdx >= outfit.items.length) return;
    const ids = outfit.items.map((it) => it.id);
    const [moved] = ids.splice(index, 1);
    ids.splice(targetIdx, 0, moved);
    const updated = await api.reorderOutfitItems(outfit.id, ids);
    onOutfitChanged(updated);
  };

  const handleAddPiece = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newPiece.label.trim()) return;
    setBusy(true);
    setError(null);
    try {
      const updated = await api.addOutfitItem(outfit.id, {
        source_image_id: newPiece.source_image_id || null,
        category: newPiece.category,
        label: newPiece.label.trim(),
        color: newPiece.color.trim() || null,
        pattern: newPiece.pattern.trim() || null,
        style: newPiece.style.trim() || null,
        bbox: newPiece.bbox,
      });
      onOutfitChanged(updated);
      setNewPiece({
        category: 'Top',
        label: '',
        color: '',
        pattern: '',
        style: '',
        source_image_id: outfit.primary_image_id || '',
        bbox: null,
      });
      setShowAddPiece(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not add piece.');
    } finally {
      setBusy(false);
    }
  };

  const handleCombineItem = async (sourceItem: OutfitItem) => {
    setBusy(true);
    try {
      const updated = await api.addOutfitItem(outfit.id, {
        source_image_id: sourceItem.source_image_id || null,
        category: sourceItem.category,
        label: sourceItem.label,
        color: sourceItem.color || null,
        pattern: sourceItem.pattern || null,
        style: sourceItem.style || null,
        bbox: sourceItem.bbox || null,
        selected_wishlist_item_id: sourceItem.selected_wishlist_item_id || null,
      });
      onOutfitChanged(updated);
      setShowCombineModal(false);
    } finally {
      setBusy(false);
    }
  };

  const handleQuickStatusChange = async (wl: WishlistItem, nextStatus: WishlistStatus) => {
    if (nextStatus === 'purchased') {
      setPurchasePrompt({
        wishlistItem: wl,
        amount:
          wl.purchase?.recorded_amount_inr !== undefined
            ? String(wl.purchase.recorded_amount_inr)
            : wl.product.price_inr !== null && wl.product.price_inr !== undefined
            ? String(wl.product.price_inr)
            : '',
      });
      return;
    }
    setBusy(true);
    try {
      await api.updateWishlistItem(wl.id, { status: nextStatus });
      const refreshed = await api.getOutfit(outfit.id);
      onOutfitChanged(refreshed);
      onWishlistChanged();
    } finally {
      setBusy(false);
    }
  };

  const confirmPurchaseAmount = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!purchasePrompt) return;
    setBusy(true);
    try {
      const amt = purchasePrompt.amount.trim() ? Number(purchasePrompt.amount) : 0;
      await api.updateWishlistItem(purchasePrompt.wishlistItem.id, {
        status: 'purchased',
        recorded_amount_inr: Number.isNaN(amt) ? 0 : amt,
      });
      const refreshed = await api.getOutfit(outfit.id);
      onOutfitChanged(refreshed);
      onWishlistChanged();
      setPurchasePrompt(null);
    } finally {
      setBusy(false);
    }
  };

  const otherOutfits = allOutfits.filter((o) => o.id !== outfit.id && o.items.length > 0);

  return (
    <div className="flex flex-1 flex-col bg-[#FEF7FF]">
      {/* Contextual Detail Header */}
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-3 border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-6 py-4">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-1.5 text-[13px] font-semibold text-[#392B51] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            <span>Back to workspace</span>
          </button>
          <div className="hidden h-5 w-px bg-[#BCAAD8]/50 sm:block" />
          <div>
            <h1 className="font-headline text-[28px] leading-none text-[#392B51]">{outfit.name}</h1>
            <p className="mt-1 text-[12px] font-medium text-[#675881]">
              {outfit.collection_name || outfit.category || 'Recents'} · {outfit.items.length}{' '}
              separated pieces · Main character energy
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setEditingMeta((v) => !v)}
            className="inline-flex items-center gap-1 rounded-full bg-[#E9DEF8] px-3.5 py-2 text-[12px] font-semibold text-[#564E63] hover:bg-[#D9C5FF]"
          >
            <span className="material-symbols-outlined text-[16px]">edit</span>
            Edit
          </button>
          <button
            type="button"
            onClick={handleDuplicateOutfit}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-full bg-[#E9DEF8] px-3.5 py-2 text-[12px] font-semibold text-[#564E63] hover:bg-[#D9C5FF]"
          >
            <span className="material-symbols-outlined text-[16px]">content_copy</span>
            Duplicate
          </button>
          <button
            type="button"
            onClick={handleDeleteOutfit}
            disabled={busy}
            className="inline-flex items-center gap-1 rounded-full bg-[#FFDAD6] px-3.5 py-2 text-[12px] font-semibold text-[#410002] hover:opacity-90"
          >
            <span className="material-symbols-outlined text-[16px]">delete</span>
          </button>
          <button
            type="button"
            onClick={handleLockLowest}
            disabled={busy || outfit.items.length === 0}
            className="inline-flex items-center justify-center gap-2 rounded-full bg-[#675788] px-5 py-2 text-[13px] font-semibold text-[#FDF7FF] transition-transform duration-300 hover:opacity-90 active:scale-95 disabled:opacity-45"
          >
            <span className="material-symbols-outlined text-[18px]">bookmark_added</span>
            <span>Lock lowest bundle</span>
          </button>
        </div>
      </header>

      <div className="flex flex-1 flex-col gap-5 px-6 py-6">
        {error && (
          <div className="rounded-xl bg-[#FFDAD6] px-4 py-3 text-[12px] font-semibold text-[#410002]">
            {error}
          </div>
        )}

        {/* Inline Edit Outfit Meta & Budget */}
        {editingMeta && (
          <form
            onSubmit={saveMeta}
            className="animate-fade-rise grid gap-3 rounded-2xl border border-[#BCAAD8]/50 bg-[#F9F0FF] p-4 sm:grid-cols-4"
          >
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#675881]">Fit name</label>
              <input
                required
                value={nameDraft}
                onChange={(e) => setNameDraft(e.target.value)}
                className="w-full rounded-xl border border-[#BCAAD8] bg-white px-3 py-2 text-[13px]"
              />
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#675881]">
                Vibe folder
              </label>
              <select
                value={colDraft}
                onChange={(e) => setColDraft(e.target.value)}
                className="w-full rounded-xl border border-[#BCAAD8] bg-white px-3 py-2 text-[13px]"
              >
                <option value="">Recents only</option>
                {collections.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#675881]">
                Occasion tag
              </label>
              <select
                value={catDraft}
                onChange={(e) => setCatDraft(e.target.value)}
                className="w-full rounded-xl border border-[#BCAAD8] bg-white px-3 py-2 text-[13px]"
              >
                <option value="">Uncategorized</option>
                {OUTFIT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="mb-1 block text-[11px] font-semibold text-[#675881]">
                Overall budget (₹)
              </label>
              <input
                type="number"
                min={0}
                value={budgetDraft}
                onChange={(e) => setBudgetDraft(e.target.value)}
                placeholder="e.g. 2500"
                className="w-full rounded-xl border border-[#BCAAD8] bg-white px-3 py-2 text-[13px]"
              />
            </div>
            <div className="flex justify-end gap-2 sm:col-span-4">
              <button
                type="button"
                onClick={() => setEditingMeta(false)}
                className="rounded-full bg-[#E9DEF8] px-4 py-1.5 text-[12px] font-semibold text-[#564E63]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-[#675788] px-5 py-1.5 text-[12px] font-semibold text-[#FDF7FF]"
              >
                Save changes
              </button>
            </div>
          </form>
        )}

        {/* Hero Outfit Summary + Rounded-Up Amount Card */}
        <section className="animate-fade-rise grid grid-cols-1 items-start gap-6 rounded-2xl border border-[#BCAAD8]/40 bg-[#F9F0FF] p-5 md:grid-cols-[180px_1fr]">
          <div className="space-y-2">
            <div className="aspect-[3/4] w-full max-w-[180px] overflow-hidden rounded-xl border border-[#BCAAD8]/30 bg-[#F5EAFF]">
              {outfit.primary_image_url ? (
                <img
                  src={authMediaUrl(outfit.primary_image_url)}
                  alt={outfit.name}
                  className="h-full w-full object-cover"
                />
              ) : (
                <div className="flex h-full flex-col items-center justify-center p-3 text-center text-[12px] font-semibold text-[#675881]">
                  <span className="material-symbols-outlined mb-1 text-[28px] text-[#675788]">
                    checkroom
                  </span>
                  {outfit.items.length} pieces
                </div>
              )}
            </div>
            {secondaryImages.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {secondaryImages.map(([imgId, url]) => (
                  <img
                    key={imgId}
                    src={authMediaUrl(url)}
                    alt="Combined source"
                    className="h-10 w-10 rounded-lg border border-[#BCAAD8]/50 object-cover"
                  />
                ))}
              </div>
            )}
          </div>

          <div className="flex flex-col justify-between gap-4">
            <div className="flex flex-wrap items-start justify-between gap-4">
              <div>
                <span className="text-[12px] font-semibold text-[#675788]">
                  No gatekeeping · full fit check
                </span>
                <h2 className="font-headline mt-1 text-[32px] leading-tight text-[#392B51]">
                  Price Breakdown &amp; Rounding
                </h2>
                <p className="mt-1 max-w-prose text-[13px] font-medium text-[#675881]">
                  Every piece below is matched across Meesho, Flipkart, Amazon, Trends, and Nykaa. Tap any store badge to customize your slay on a budget.
                </p>
              </div>

              {/* Rounded-Up Total Box */}
              <div className="shrink-0 rounded-2xl bg-[#D9C5FF] px-5 py-3 text-right text-[#4D3D6D]">
                <span className="block text-[11px] font-semibold">Rounded-up estimate</span>
                <span className="font-headline text-[32px] leading-tight">
                  {roundStep === 1 ? formatINR(exactTotal) : `~${formatINR(roundedTotal)}`}
                </span>
                <span className="font-mono mt-0.5 block text-[12px] font-semibold">
                  Exact sum: {formatINR(exactTotal)}
                </span>
              </div>
            </div>

            {/* Rounding Controls & Savings Pill */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#BCAAD8]/30 pt-3">
              <div className="flex flex-wrap items-center gap-1.5" role="group">
                <span className="mr-1 text-[12px] font-semibold text-[#675881]">Round up to:</span>
                {(
                  [
                    [100, 'Nearest ₹100'],
                    [500, 'Nearest ₹500'],
                    [1, 'Exact'],
                  ] as const
                ).map(([step, label]) => (
                  <button
                    key={step}
                    type="button"
                    onClick={() => setRoundStep(step)}
                    className={`rounded-full px-3.5 py-1 text-[12px] font-semibold transition-colors duration-300 ${
                      roundStep === step
                        ? 'bg-[#675788] text-[#FDF7FF]'
                        : 'border border-[#BCAAD8]/50 bg-white text-[#392B51] hover:border-[#675788]'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>

              {savingsVsMax > 0 && (
                <span className="font-mono rounded-full bg-[#95F8A7] px-3.5 py-1 text-[12px] font-semibold text-[#00210A]">
                  Lowkey saving {formatINR(savingsVsMax)} vs max
                </span>
              )}
            </div>

            {/* Budget & Completion Tracker Strip */}
            <div className="rounded-xl border border-[#BCAAD8]/35 bg-white p-3.5">
              <div className="flex flex-wrap items-center justify-between gap-2 text-[12px]">
                <span className="font-semibold text-[#392B51]">{bs.summary_message}</span>
                <span className="font-mono font-semibold text-[#675788]">
                  {bs.completed_items}/{bs.total_items} ready ({bs.completion_percent}%)
                </span>
              </div>
              <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-[#EBDCFF]">
                <div
                  style={{ width: `${bs.completion_percent}%` }}
                  className="h-full rounded-full bg-[#675788] transition-all duration-300"
                />
              </div>
              <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 text-[11px] font-medium text-[#675881]">
                <span>
                  Spent (confirmed):{' '}
                  <strong className="font-mono text-[#392B51]">
                    {formatINR(bs.amount_spent_inr)}
                  </strong>
                </span>
                <span>
                  Pending:{' '}
                  <strong className="font-mono text-[#675788]">
                    {formatINR(bs.pending_cost_inr)}
                  </strong>
                </span>
                {outfit.budget_inr !== null && outfit.budget_inr !== undefined && (
                  <span>
                    Budget ({formatINR(outfit.budget_inr)}):{' '}
                    <strong
                      className={`font-mono ${
                        (bs.budget_delta_inr || 0) < 0 ? 'text-[#BF0715]' : 'text-[#006D30]'
                      }`}
                    >
                      {(bs.budget_delta_inr || 0) >= 0 ? 'Surplus ' : 'Deficit '}
                      {formatINR(Math.abs(bs.budget_delta_inr || 0))}
                    </strong>
                  </span>
                )}
              </div>
            </div>
          </div>
        </section>

        {/* Green-to-Red Rate Legend & Piece Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#BCAAD8]/30 bg-[#F5EAFF] px-4 py-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[12px] font-semibold text-[#675881]">
              Separated pieces &amp; similar app findings
            </span>
            <span className="font-mono rounded-full bg-[#95F8A7] px-2.5 py-0.5 text-[11px] font-semibold text-[#00210A]">
              Min (Green)
            </span>
            <span className="font-mono rounded-full bg-[#FFDCC3] px-2.5 py-0.5 text-[11px] font-semibold text-[#2F1500]">
              Mid (Amber)
            </span>
            <span className="font-mono rounded-full bg-[#FFDAD6] px-2.5 py-0.5 text-[11px] font-semibold text-[#410002]">
              Max (Red)
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowCombineModal(true)}
              className="inline-flex items-center gap-1 rounded-full bg-white px-3 py-1 text-[12px] font-semibold text-[#392B51] border border-[#BCAAD8]/50 hover:border-[#675788]"
            >
              <span className="material-symbols-outlined text-[16px] text-[#675788]">layers</span>
              Combine look
            </button>
            <button
              type="button"
              onClick={() => setShowAddPiece((v) => !v)}
              className="inline-flex items-center gap-1 rounded-full bg-[#675788] px-3.5 py-1 text-[12px] font-semibold text-[#FDF7FF]"
            >
              <span className="material-symbols-outlined text-[16px]">add</span>
              Add piece
            </button>
          </div>
        </div>

        {/* Add Missing Piece Form */}
        {showAddPiece && (
          <form
            onSubmit={handleAddPiece}
            className="animate-fade-rise space-y-3 rounded-2xl border border-[#675788]/40 bg-white p-4"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-[13px] font-bold text-[#392B51]">Add missing piece</h3>
              {newPiece.source_image_id && (
                <button
                  type="button"
                  onClick={() => {
                    const img = allUploads.find((u) => u.id === newPiece.source_image_id);
                    if (img) {
                      setCropTarget({ mode: 'new', imageId: img.id, imageUrl: img.image_url });
                    }
                  }}
                  className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#675788] hover:underline"
                >
                  <span className="material-symbols-outlined text-[16px]">crop</span>
                  {newPiece.bbox ? 'Crop selected (change)' : 'Crop region from photo'}
                </button>
              )}
            </div>
            <div className="grid gap-2.5 sm:grid-cols-3">
              <select
                value={newPiece.category}
                onChange={(e) => setNewPiece({ ...newPiece, category: e.target.value })}
                className="rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-2 text-[13px]"
              >
                {ITEM_CATEGORIES.filter((c) => c !== 'Uncertain').map((c) => (
                  <option key={c} value={c}>
                    {c}
                  </option>
                ))}
              </select>
              <input
                required
                value={newPiece.label}
                onChange={(e) => setNewPiece({ ...newPiece, label: e.target.value })}
                placeholder="Piece description (e.g., Tan Leather Loafers)"
                className="rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-2 text-[13px] sm:col-span-2"
              />
              <input
                value={newPiece.color}
                onChange={(e) => setNewPiece({ ...newPiece, color: e.target.value })}
                placeholder="Colour"
                className="rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-2 text-[13px]"
              />
              <input
                value={newPiece.pattern}
                onChange={(e) => setNewPiece({ ...newPiece, pattern: e.target.value })}
                placeholder="Pattern"
                className="rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-2 text-[13px]"
              />
              <select
                value={newPiece.source_image_id}
                onChange={(e) =>
                  setNewPiece({ ...newPiece, source_image_id: e.target.value, bbox: null })
                }
                className="rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-2 text-[13px]"
              >
                <option value="">No source photo</option>
                {allUploads.map((u) => (
                  <option key={u.id} value={u.id}>
                    Photo: {u.original_filename}
                  </option>
                ))}
              </select>
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddPiece(false)}
                className="rounded-full bg-[#E9DEF8] px-4 py-1.5 text-[12px] font-semibold text-[#564E63]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-[#675788] px-4 py-1.5 text-[12px] font-semibold text-[#FDF7FF]"
              >
                Add piece
              </button>
            </div>
          </form>
        )}

        {/* Separated Pieces List */}
        <section className="flex flex-col gap-4">
          {outfit.items.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-[#BCAAD8] bg-white p-10 text-center text-[13px] font-medium text-[#675881]">
              No pieces in this look yet. Click "Add piece" or "Combine look" above.
            </div>
          ) : (
            outfit.items.map((item, idx) => {
              const wl = item.selected_wishlist_item;
              const isEditing = editingItemId === item.id;
              const sourceImgUrl = item.source_image_url || outfit.primary_image_url;
              const findings = item.store_findings || [];
              const minP = findings.length ? findings[0].price_inr : null;
              const maxP = findings.length ? findings[findings.length - 1].price_inr : null;

              return (
                <article
                  key={item.id}
                  className="animate-fade-rise flex flex-col gap-3 rounded-2xl border border-[#BCAAD8]/40 bg-white p-4"
                >
                  {/* Piece Header */}
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="flex min-w-0 flex-1 items-start gap-3">
                      {(item.crop_url || item.preview_image_url) ? (
                        <img
                          src={authMediaUrl(item.crop_url || item.preview_image_url)}
                          alt={item.label}
                          className={`h-16 w-16 shrink-0 rounded-xl border border-[#BCAAD8]/40 bg-[#F9F0FF] ${
                            item.crop_url ? 'object-cover' : 'object-contain'
                          }`}
                        />
                      ) : null}
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className="text-[12px] font-semibold text-[#675788]">
                            Piece {idx + 1} · {item.category}
                          </span>
                          {item.uncertain && (
                            <span className="rounded-full bg-[#FFDCC3] px-2.5 py-0.5 text-[11px] font-semibold text-[#2F1500]">
                              Uncertain — edit to confirm
                            </span>
                          )}
                          {wl && (
                            <span
                              className={`rounded-full border px-2.5 py-0.5 text-[10px] font-semibold ${
                                WISHLIST_STATUS_META[wl.status]?.badgeClass || ''
                              }`}
                            >
                              {WISHLIST_STATUS_META[wl.status]?.label || wl.status}
                            </span>
                          )}
                        </div>
                        <h3 className="mt-0.5 text-[16px] font-bold text-[#392B51]">{item.label}</h3>
                        <p className="text-[12px] font-medium text-[#675881]">
                          {[item.color, item.pattern, item.style].filter(Boolean).join(' · ') ||
                            'Tap a store badge below or search custom URLs'}
                        </p>
                      </div>
                    </div>

                    <div className="flex flex-col items-end gap-1.5">
                      {wl ? (
                        <div className="text-right">
                          <span className="block text-[11px] font-semibold text-[#675881]">
                            Selected: {wl.product.retailer}
                          </span>
                          <span className="font-mono text-[14px] font-semibold text-[#675788]">
                            {wl.status === 'purchased' && wl.purchase
                              ? `Paid ${formatINR(wl.purchase.recorded_amount_inr)}`
                              : formatINR(wl.product.price_inr)}
                          </span>
                        </div>
                      ) : minP !== null && maxP !== null ? (
                        <span className="font-mono text-[12px] font-semibold text-[#675881]">
                          Range {formatINR(minP)} – {formatINR(maxP)}
                        </span>
                      ) : null}

                      {/* Piece controls */}
                      <div className="flex flex-wrap items-center gap-1">
                        <button
                          type="button"
                          disabled={idx === 0}
                          onClick={() => moveItem(idx, -1)}
                          title="Move up"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F5EAFF] text-[#392B51] disabled:opacity-30"
                        >
                          <span className="material-symbols-outlined text-[16px]">arrow_upward</span>
                        </button>
                        <button
                          type="button"
                          disabled={idx === outfit.items.length - 1}
                          onClick={() => moveItem(idx, 1)}
                          title="Move down"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F5EAFF] text-[#392B51] disabled:opacity-30"
                        >
                          <span className="material-symbols-outlined text-[16px]">arrow_downward</span>
                        </button>
                        {sourceImgUrl && (
                          <button
                            type="button"
                            onClick={() =>
                              setCropTarget({ mode: 'existing', item, imageUrl: sourceImgUrl })
                            }
                            title="Crop from photo"
                            className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F5EAFF] text-[#675788]"
                          >
                            <span className="material-symbols-outlined text-[16px]">crop</span>
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => startEditItem(item)}
                          title="Edit piece"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F5EAFF] text-[#392B51]"
                        >
                          <span className="material-symbols-outlined text-[16px]">edit</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = await api.duplicateOutfitItem(outfit.id, item.id);
                            onOutfitChanged(updated);
                          }}
                          title="Duplicate piece"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F5EAFF] text-[#392B51]"
                        >
                          <span className="material-symbols-outlined text-[16px]">content_copy</span>
                        </button>
                        <button
                          type="button"
                          onClick={async () => {
                            const updated = await api.deleteOutfitItem(outfit.id, item.id);
                            onOutfitChanged(updated);
                          }}
                          title="Remove piece"
                          className="flex h-7 w-7 items-center justify-center rounded-full bg-[#FFDAD6] text-[#410002]"
                        >
                          <span className="material-symbols-outlined text-[16px]">delete</span>
                        </button>
                      </div>
                    </div>
                  </div>

                  {/* Inline Item Editor */}
                  {isEditing && (
                    <div className="space-y-2 rounded-xl border border-[#BCAAD8]/50 bg-[#F9F0FF] p-3">
                      <div className="grid gap-2 sm:grid-cols-3">
                        <select
                          value={itemForm.category}
                          onChange={(e) => setItemForm({ ...itemForm, category: e.target.value })}
                          className="rounded-xl border border-[#BCAAD8] bg-white px-2.5 py-1.5 text-[12px]"
                        >
                          {ITEM_CATEGORIES.map((c) => (
                            <option key={c} value={c}>
                              {c}
                            </option>
                          ))}
                        </select>
                        <input
                          value={itemForm.label}
                          onChange={(e) => setItemForm({ ...itemForm, label: e.target.value })}
                          className="rounded-xl border border-[#BCAAD8] bg-white px-2.5 py-1.5 text-[12px] sm:col-span-2"
                        />
                        <input
                          value={itemForm.color}
                          onChange={(e) => setItemForm({ ...itemForm, color: e.target.value })}
                          placeholder="Colour"
                          className="rounded-xl border border-[#BCAAD8] bg-white px-2.5 py-1.5 text-[12px]"
                        />
                        <input
                          value={itemForm.pattern}
                          onChange={(e) => setItemForm({ ...itemForm, pattern: e.target.value })}
                          placeholder="Pattern"
                          className="rounded-xl border border-[#BCAAD8] bg-white px-2.5 py-1.5 text-[12px]"
                        />
                        <input
                          type="number"
                          min={0}
                          value={itemForm.target_budget_inr}
                          onChange={(e) =>
                            setItemForm({ ...itemForm, target_budget_inr: e.target.value })
                          }
                          placeholder="Target ₹"
                          className="rounded-xl border border-[#BCAAD8] bg-white px-2.5 py-1.5 text-[12px]"
                        />
                      </div>
                      <div className="flex justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingItemId(null)}
                          className="rounded-full bg-[#E9DEF8] px-3 py-1 text-[11px] font-semibold text-[#564E63]"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          onClick={() => saveEditItem(item.id)}
                          className="rounded-full bg-[#675788] px-3.5 py-1 text-[11px] font-semibold text-[#FDF7FF]"
                        >
                          Save
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Green-to-Red Cross-Store Finding Buttons */}
                  <div className="flex flex-wrap items-center gap-2 border-t border-[#BCAAD8]/30 pt-3">
                    {findings.map((f) => {
                      const tierClasses =
                        f.rate_tier === 'min'
                          ? 'bg-[#95F8A7] text-[#00210A]'
                          : f.rate_tier === 'max'
                          ? 'bg-[#FFDAD6] text-[#410002]'
                          : 'bg-[#FFDCC3] text-[#2F1500]';
                      const ringClass = f.is_selected
                        ? 'ring-2 ring-[#675788] ring-offset-2'
                        : 'opacity-90 hover:opacity-100';

                      return (
                        <button
                          key={f.product.id}
                          type="button"
                          disabled={busy}
                          onClick={() => handleSelectStoreFinding(item, f)}
                          className={`flex min-w-[122px] flex-col items-start gap-0.5 rounded-xl px-3.5 py-2 text-left transition-all duration-300 ${tierClasses} ${ringClass}`}
                        >
                          <div className="flex w-full items-center justify-between gap-2">
                            <span className="text-[12px] font-semibold">{f.app}</span>
                            <span className="font-mono text-[11px] font-semibold">
                              {f.rate_label}
                            </span>
                          </div>
                          <span className="font-mono text-[13px] font-semibold">
                            {formatINR(f.price_inr)}
                          </span>
                          <span className="text-[11px] font-medium opacity-80">
                            {f.delivery_note}
                          </span>
                        </button>
                      );
                    })}
                  </div>

                  {/* Wishlist Status & More Alternatives / Direct Link */}
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#BCAAD8]/20 pt-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {wl && (
                        <>
                          <select
                            value={wl.status}
                            onChange={(e) =>
                              handleQuickStatusChange(wl, e.target.value as WishlistStatus)
                            }
                            className="rounded-full border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-1 text-[11px] font-semibold text-[#392B51]"
                          >
                            <option value="want_to_buy">Want to buy</option>
                            <option value="already_own">Already own</option>
                            <option value="purchased">Purchased</option>
                            <option value="looking_for_alternative">Looking for alternative</option>
                          </select>
                          <a
                            href={wl.product.url}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1 rounded-full border border-[#BCAAD8]/60 bg-white px-3 py-1 text-[11px] font-semibold text-[#392B51] hover:border-[#675788]"
                            title="Opens retailer search in new tab. Never marks purchased."
                          >
                            Open {wl.product.retailer}
                            <span className="material-symbols-outlined text-[13px]">
                              open_in_new
                            </span>
                          </a>
                        </>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {wishlist.length > 0 && (
                        <select
                          value=""
                          onChange={async (e) => {
                            if (!e.target.value) return;
                            const updated = await api.updateOutfitItem(outfit.id, item.id, {
                              selected_wishlist_item_id: e.target.value,
                            });
                            onOutfitChanged(updated);
                          }}
                          className="max-w-[180px] rounded-full border border-[#BCAAD8]/60 bg-white px-3 py-1 text-[11px] font-semibold text-[#392B51]"
                        >
                          <option value="">Attach from wishlist...</option>
                          {wishlist.map((w) => (
                            <option key={w.id} value={w.id}>
                              {w.product.title} ({w.product.retailer})
                            </option>
                          ))}
                        </select>
                      )}
                      <button
                        type="button"
                        onClick={() => setDiscoveryTarget(item)}
                        className="inline-flex items-center gap-1 text-[12px] font-semibold text-[#675788] hover:underline"
                      >
                        <span className="material-symbols-outlined text-[15px]">search</span>
                        More alternatives / Add URL
                      </button>
                    </div>
                  </div>
                </article>
              );
            })
          )}
        </section>
      </div>

      {/* Crop Modal */}
      {cropTarget && (
        <ImageCropModal
          imageUrl={cropTarget.imageUrl}
          initialBox={cropTarget.mode === 'existing' ? cropTarget.item.bbox : newPiece.bbox}
          onClose={() => setCropTarget(null)}
          onConfirm={async (bbox) => {
            if (cropTarget.mode === 'new') {
              setNewPiece((prev) => ({ ...prev, bbox }));
              setCropTarget(null);
            } else {
              const updated = await api.updateOutfitItem(outfit.id, cropTarget.item.id, { bbox });
              onOutfitChanged(updated);
              setCropTarget(null);
            }
          }}
        />
      )}

      {/* Product Discovery Drawer */}
      {discoveryTarget && (
        <ProductDiscoveryDrawer
          initialQuery={discoveryTarget.label}
          initialCategory={discoveryTarget.category}
          initialColor={discoveryTarget.color}
          initialPattern={discoveryTarget.pattern}
          initialStyle={discoveryTarget.style}
          targetBudgetInr={discoveryTarget.target_budget_inr}
          outfitId={outfit.id}
          outfitItemId={discoveryTarget.id}
          onClose={() => setDiscoveryTarget(null)}
          onSavedToWishlist={async () => {
            const refreshed = await api.getOutfit(outfit.id);
            onOutfitChanged(refreshed);
            onWishlistChanged();
          }}
        />
      )}

      {/* Combine from Another Look Modal */}
      {showCombineModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#110B1D]/55 p-4">
          <div className="flex max-h-[80vh] w-full max-w-2xl flex-col overflow-hidden rounded-2xl border border-[#BCAAD8]/50 bg-[#FEF7FF] shadow-2xl">
            <div className="flex items-center justify-between border-b border-[#BCAAD8]/40 bg-[#F9F0FF] px-5 py-4">
              <div>
                <h3 className="font-headline text-[24px] text-[#392B51]">
                  Combine pieces from another fit
                </h3>
                <p className="text-[12px] text-[#675881]">
                  Mix pieces from other inspiration images into "{outfit.name}"
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowCombineModal(false)}
                className="rounded-full bg-[#E9DEF8] px-3.5 py-1 text-[12px] font-semibold text-[#564E63]"
              >
                Close
              </button>
            </div>
            <div className="flex-1 space-y-4 overflow-y-auto p-5">
              {otherOutfits.length === 0 ? (
                <p className="py-8 text-center text-[13px] text-[#675881]">
                  Upload or create another fit first to combine pieces across looks.
                </p>
              ) : (
                otherOutfits.map((other) => (
                  <div
                    key={other.id}
                    className="rounded-2xl border border-[#BCAAD8]/40 bg-white p-4"
                  >
                    <p className="mb-2.5 text-[12px] font-bold text-[#675788]">{other.name}</p>
                    <div className="grid gap-2 sm:grid-cols-2">
                      {other.items.map((it) => (
                        <div
                          key={it.id}
                          className="flex items-center justify-between gap-2 rounded-xl border border-[#BCAAD8]/30 bg-[#F9F0FF] p-2.5"
                        >
                          <div className="flex min-w-0 items-center gap-2">
                            {it.crop_url && (
                              <img
                                src={authMediaUrl(it.crop_url)}
                                alt={it.label}
                                className="h-10 w-10 rounded-lg object-cover"
                              />
                            )}
                            <div className="min-w-0">
                              <p className="truncate text-[12px] font-semibold text-[#392B51]">
                                {it.label}
                              </p>
                              <p className="text-[11px] text-[#675881]">{it.category}</p>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => handleCombineItem(it)}
                            className="shrink-0 rounded-full bg-[#675788] px-3 py-1 text-[11px] font-semibold text-[#FDF7FF]"
                          >
                            Add
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        </div>
      )}

      {/* User-confirmed Purchase Amount Modal */}
      {purchasePrompt && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#110B1D]/55 p-4">
          <form
            onSubmit={confirmPurchaseAmount}
            className="w-full max-w-sm space-y-4 rounded-2xl border border-[#BCAAD8]/50 bg-white p-5 shadow-2xl"
          >
            <div>
              <h3 className="text-[15px] font-bold text-[#392B51]">Confirm purchase amount</h3>
              <p className="mt-1 text-[12px] text-[#675881]">
                Enter the actual amount paid for{' '}
                <strong className="text-[#392B51]">
                  {purchasePrompt.wishlistItem.product.title}
                </strong>
                .
              </p>
            </div>
            <div>
              <label className="mb-1 block text-[12px] font-semibold text-[#675881]">
                Amount paid (₹)
              </label>
              <input
                type="number"
                min={0}
                required
                value={purchasePrompt.amount}
                onChange={(e) =>
                  setPurchasePrompt({ ...purchasePrompt, amount: e.target.value })
                }
                className="w-full rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3 py-2 text-[14px]"
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setPurchasePrompt(null)}
                className="rounded-full bg-[#E9DEF8] px-4 py-1.5 text-[12px] font-semibold text-[#564E63]"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={busy}
                className="rounded-full bg-[#675788] px-4 py-1.5 text-[12px] font-semibold text-[#FDF7FF]"
              >
                Confirm purchase
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
};
