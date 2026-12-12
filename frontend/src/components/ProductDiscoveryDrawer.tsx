import React, { useEffect, useState } from 'react';
import {
  Check,
  ExternalLink,
  Info,
  Plus,
  Search,
  Sparkles,
  Tag,
  X,
} from 'lucide-react';
import { api } from '../api';
import {
  formatINR,
  type ProductDiscoveryResponse,
  type SearchResultCard,
  type WishlistItem,
  type WishlistStatus,
} from '../types';

interface ProductDiscoveryDrawerProps {
  initialQuery: string;
  initialCategory?: string | null;
  initialColor?: string | null;
  initialPattern?: string | null;
  initialStyle?: string | null;
  targetBudgetInr?: number | null;
  outfitId?: string;
  outfitItemId?: string;
  onSavedToWishlist: (item: WishlistItem) => void;
  onClose: () => void;
}

export const ProductDiscoveryDrawer: React.FC<ProductDiscoveryDrawerProps> = ({
  initialQuery,
  initialCategory,
  initialColor,
  initialPattern,
  initialStyle,
  targetBudgetInr,
  outfitId,
  outfitItemId,
  onSavedToWishlist,
  onClose,
}) => {
  const [query, setQuery] = useState(initialQuery);
  const [maxPrice, setMaxPrice] = useState(targetBudgetInr ? String(targetBudgetInr) : '');
  const [results, setResults] = useState<ProductDiscoveryResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [savedProductIds, setSavedProductIds] = useState<Set<string>>(new Set());

  // Manual URL add form
  const [showManualForm, setShowManualForm] = useState(false);
  const [mTitle, setMTitle] = useState(initialQuery);
  const [mRetailer, setMRetailer] = useState('Myntra');
  const [mUrl, setMUrl] = useState('');
  const [mPrice, setMPrice] = useState('');
  const [mStatus, setMStatus] = useState<WishlistStatus>('want_to_buy');
  const [mSubmitting, setMSubmitting] = useState(false);

  const runSearch = async (searchText: string, maxP: string) => {
    setLoading(true);
    setError(null);
    try {
      const parsedMax = maxP.trim() ? Number(maxP) : undefined;
      const data = await api.searchProducts({
        q: searchText,
        category: initialCategory || undefined,
        color: initialColor || undefined,
        pattern: initialPattern || undefined,
        style: initialStyle || undefined,
        max_price_inr: parsedMax && !Number.isNaN(parsedMax) ? parsedMax : undefined,
      });
      setResults(data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Product search failed.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    runSearch(initialQuery, targetBudgetInr ? String(targetBudgetInr) : '');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [initialQuery, initialCategory, initialColor, initialPattern, initialStyle]);

  const handleSave = async (card: SearchResultCard, status: WishlistStatus = 'want_to_buy') => {
    setSavingId(card.product.id);
    setError(null);
    try {
      const wl = await api.saveToWishlist({
        product_id: card.product.id,
        status,
        outfit_ids: outfitId ? [outfitId] : [],
        outfit_item_id: outfitItemId || undefined,
      });
      setSavedProductIds((prev) => new Set(prev).add(card.product.id));
      onSavedToWishlist(wl);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save product.');
    } finally {
      setSavingId(null);
    }
  };

  const handleManualSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!mTitle.trim() || !mUrl.trim()) return;
    setMSubmitting(true);
    setError(null);
    try {
      const wl = await api.addManualProduct({
        title: mTitle.trim(),
        retailer: mRetailer.trim() || 'Custom retailer',
        url: mUrl.trim(),
        price_inr: mPrice.trim() ? Number(mPrice) : null,
        category: initialCategory || null,
        color: initialColor || null,
        status: mStatus,
        outfit_ids: outfitId ? [outfitId] : [],
        outfit_item_id: outfitItemId || undefined,
      });
      onSavedToWishlist(wl);
      setShowManualForm(false);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to add manual product.');
    } finally {
      setMSubmitting(false);
    }
  };

  const renderPriceBadge = (card: SearchResultCard) => {
    const p = card.product;
    if (p.price_status === 'unverified_search' || p.price_inr === null || p.price_inr === undefined) {
      return (
        <span className="inline-flex items-center gap-1 rounded-md border border-[#E5DFD6] bg-[#F5F1EA] px-2 py-0.5 text-[11px] text-[#6E6A65]">
          Live search · check price on {p.retailer}
        </span>
      );
    }
    const checkedDate = new Date(p.last_checked_at).toLocaleDateString('en-IN', {
      day: 'numeric',
      month: 'short',
    });
    return (
      <span className="inline-flex items-center gap-1 rounded-md border border-[#E5DFD6] bg-[#F5F1EA] px-2 py-0.5 text-[11px] text-[#6E6A65]">
        {p.price_status === 'verified_current' ? 'Verified current' : 'Last-recorded price'} · {checkedDate}
      </span>
    );
  };

  const renderGroup = (title: string, cards: SearchResultCard[]) => {
    if (!cards.length) return null;
    return (
      <div className="space-y-2.5">
        <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6E6A65]">{title}</h4>
        <div className="space-y-2.5">
          {cards.map((card) => {
            const p = card.product;
            const isSaved = savedProductIds.has(p.id);
            return (
              <div
                key={`${card.group}-${p.id}`}
                className="flex flex-col gap-3 rounded-xl border border-[#E7E2DA] bg-white p-3.5 sm:flex-row sm:items-center"
              >
                <img
                  src={p.image_url || undefined}
                  alt={p.title}
                  className="h-20 w-24 shrink-0 rounded-lg border border-[#EFEAE2] bg-[#FAF8F5] object-contain"
                />
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="rounded-md bg-[#4E3E66]/10 px-2 py-0.5 text-[11px] font-medium text-[#4E3E66]">
                      {p.retailer}
                    </span>
                    {renderPriceBadge(card)}
                  </div>
                  <p className="text-sm font-medium text-[#1B1917]">{p.title}</p>
                  <p className="text-xs text-[#6E6A65]">{card.match_reason}</p>
                  <div className="flex flex-wrap items-center gap-3 pt-1">
                    {p.price_inr !== null && p.price_inr !== undefined ? (
                      <span className="text-sm font-semibold text-[#1B1917]">
                        {formatINR(p.price_inr)}
                      </span>
                    ) : (
                      <span className="text-xs font-medium text-[#6E6A65]">Check price on site</span>
                    )}
                    <span className="text-[11px] text-[#6E6A65]">
                      {p.availability === 'in_stock' ? 'Listed in catalog' : 'Verify availability on link'}
                    </span>
                  </div>
                </div>

                <div className="flex shrink-0 flex-row gap-2 sm:flex-col sm:items-end">
                  <button
                    type="button"
                    disabled={savingId === p.id}
                    onClick={() => handleSave(card, 'want_to_buy')}
                    className={`inline-flex items-center justify-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-semibold transition ${
                      isSaved
                        ? 'bg-[#95F8A7] text-[#00210A]'
                        : 'bg-[#675788] text-[#FDF7FF] hover:opacity-90'
                    }`}
                  >
                    {isSaved ? <Check className="h-3.5 w-3.5" /> : <Plus className="h-3.5 w-3.5" />}
                    {isSaved
                      ? outfitItemId
                        ? 'Linked to piece'
                        : 'Saved'
                      : outfitItemId
                      ? 'Use & save'
                      : 'Save'}
                  </button>
                  <a
                    href={p.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center justify-center gap-1 rounded-lg border border-[#DCD5CA] bg-white px-3 py-1.5 text-xs font-medium text-[#1B1917] hover:bg-[#F5F1EA]"
                    title="Opens retailer page in a new tab. Does not mark item as purchased."
                  >
                    Open {p.retailer}
                    <ExternalLink className="h-3 w-3" />
                  </a>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="fixed inset-0 z-50 flex justify-end bg-[#110B1D]/50 backdrop-blur-[1px]">
      <div className="flex h-full w-full max-w-2xl flex-col border-l border-[#BCAAD8]/50 bg-[#FEF7FF] shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-[#BCAAD8]/40 bg-[#F9F0FF] px-5 py-4">
          <div>
            <h3 className="font-headline text-[24px] leading-tight text-[#392B51]">Find products &amp; alternatives</h3>
            <p className="text-xs font-medium text-[#675881]">
              Item-level search across Indian retailers · Outbound clicks never mark items purchased
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full bg-[#F0E3FF] p-1.5 text-[#392B51] hover:bg-[#D9C5FF]"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Search Controls */}
        <div className="border-b border-[#BCAAD8]/40 bg-[#F5EAFF] px-5 py-3.5">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              runSearch(query, maxPrice);
            }}
            className="flex flex-col gap-2 sm:flex-row"
          >
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-[#6E6A65]" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                placeholder="Describe piece (e.g., cream linen shirt)"
                className="w-full rounded-lg border border-[#DCD5CA] bg-white py-2 pl-9 pr-3 text-sm text-[#1B1917] focus:border-[#4E3E66] focus:outline-none"
              />
            </div>
            <div className="flex gap-2">
              <input
                type="number"
                min={0}
                value={maxPrice}
                onChange={(e) => setMaxPrice(e.target.value)}
                placeholder="Max ₹"
                className="w-28 rounded-lg border border-[#DCD5CA] bg-white px-3 py-2 text-sm text-[#1B1917] focus:border-[#4E3E66] focus:outline-none"
              />
              <button
                type="submit"
                className="rounded-full bg-[#675788] px-4 py-2 text-xs font-semibold text-[#FDF7FF] hover:opacity-90"
              >
                Search
              </button>
            </div>
          </form>

          <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap gap-1.5 text-[11px] text-[#6E6A65]">
              {initialCategory && (
                <span className="rounded-full border border-[#E5DFD6] bg-white px-2.5 py-0.5">
                  Type: {initialCategory}
                </span>
              )}
              {initialColor && (
                <span className="rounded-full border border-[#E5DFD6] bg-white px-2.5 py-0.5">
                  Colour: {initialColor}
                </span>
              )}
              {initialPattern && (
                <span className="rounded-full border border-[#E5DFD6] bg-white px-2.5 py-0.5">
                  Pattern: {initialPattern}
                </span>
              )}
              {initialStyle && (
                <span className="rounded-full border border-[#E5DFD6] bg-white px-2.5 py-0.5">
                  Style: {initialStyle}
                </span>
              )}
            </div>

            <button
              type="button"
              onClick={() => setShowManualForm((v) => !v)}
              className="inline-flex items-center gap-1 text-xs font-medium text-[#4E3E66] hover:underline"
            >
              <Tag className="h-3.5 w-3.5" />
              {showManualForm ? 'Hide manual URL form' : 'Add product by URL'}
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          {error && (
            <div className="rounded-xl border border-[#7A2E45]/25 bg-[#7A2E45]/8 px-4 py-3 text-xs text-[#7A2E45]">
              {error}
            </div>
          )}

          {showManualForm && (
            <form
              onSubmit={handleManualSubmit}
              className="space-y-3 rounded-xl border border-[#4E3E66]/25 bg-white p-4"
            >
              <div className="flex items-center justify-between">
                <h4 className="text-sm font-semibold text-[#1B1917]">
                  Add a product manually using a URL
                </h4>
              </div>
              <div className="grid gap-3 sm:grid-cols-2">
                <input
                  required
                  value={mTitle}
                  onChange={(e) => setMTitle(e.target.value)}
                  placeholder="Product title"
                  className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-xs focus:border-[#4E3E66] focus:outline-none sm:col-span-2"
                />
                <input
                  required
                  value={mUrl}
                  onChange={(e) => setMUrl(e.target.value)}
                  placeholder="https://www.myntra.com/..."
                  className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-xs focus:border-[#4E3E66] focus:outline-none sm:col-span-2"
                />
                <input
                  required
                  value={mRetailer}
                  onChange={(e) => setMRetailer(e.target.value)}
                  placeholder="Retailer (e.g., Myntra, AJIO, Amazon India)"
                  className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-xs focus:border-[#4E3E66] focus:outline-none"
                />
                <input
                  type="number"
                  min={0}
                  value={mPrice}
                  onChange={(e) => setMPrice(e.target.value)}
                  placeholder="Price in ₹ (optional)"
                  className="rounded-lg border border-[#DCD5CA] px-3 py-2 text-xs focus:border-[#4E3E66] focus:outline-none"
                />
                <select
                  value={mStatus}
                  onChange={(e) => setMStatus(e.target.value as WishlistStatus)}
                  className="rounded-lg border border-[#DCD5CA] bg-white px-3 py-2 text-xs focus:border-[#4E3E66] focus:outline-none sm:col-span-2"
                >
                  <option value="want_to_buy">Want to buy</option>
                  <option value="already_own">Already own</option>
                  <option value="purchased">Purchased</option>
                  <option value="looking_for_alternative">Looking for alternative</option>
                </select>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowManualForm(false)}
                  className="rounded-lg border border-[#DCD5CA] px-3 py-1.5 text-xs text-[#1B1917]"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={mSubmitting}
                  className="rounded-lg bg-[#4E3E66] px-3.5 py-1.5 text-xs font-medium text-white hover:bg-[#3F3154]"
                >
                  {mSubmitting ? 'Saving...' : 'Save manual product'}
                </button>
              </div>
            </form>
          )}

          {loading && (
            <div className="rounded-xl border border-[#E7E2DA] bg-white p-8 text-center text-sm text-[#6E6A65]">
              Searching Indian retailers and ranking visual & budget matches...
            </div>
          )}

          {!loading && results && (
            <>
              <div className="flex items-start gap-2.5 rounded-xl border border-[#E5DFD6] bg-[#F4F0E9] p-3.5 text-xs text-[#6E6A65]">
                <Info className="mt-0.5 h-4 w-4 shrink-0 text-[#4E3E66]" />
                <span>{results.disclaimer}</span>
              </div>

              {renderGroup('Closest visual match', results.closest_match)}
              {renderGroup('Cheapest suitable alternative', results.cheapest_alternative)}
              {renderGroup('Best value', results.best_value)}

              <div className="space-y-2.5 pt-2">
                <div className="flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5 text-[#4E3E66]" />
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6E6A65]">
                    Direct Indian retailer searches
                  </h4>
                </div>
                <div className="grid gap-2 sm:grid-cols-2">
                  {results.retailer_search_links.map((card) => (
                    <div
                      key={card.product.id}
                      className="flex items-center justify-between gap-2 rounded-xl border border-[#E7E2DA] bg-white p-3"
                    >
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-[#1B1917]">{card.product.retailer}</p>
                        <p className="truncate text-[11px] text-[#6E6A65]">
                          {results.query_summary}
                        </p>
                      </div>
                      <a
                        href={card.product.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-[#DCD5CA] px-2.5 py-1.5 text-[11px] font-medium text-[#1B1917] hover:bg-[#F5F1EA]"
                      >
                        Search
                        <ExternalLink className="h-3 w-3" />
                      </a>
                    </div>
                  ))}
                </div>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
