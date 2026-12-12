import React, { useState } from 'react';
import { api, authMediaUrl } from '../api';
import {
  formatINR,
  getOutfitMinTotal,
  type Collection,
  type Outfit,
} from '../types';

interface CollectionGridViewProps {
  collections: Collection[];
  outfits: Outfit[];
  initialCollectionId: string | 'all';
  maxBudget: number | 'all';
  onChangeMaxBudget: (val: number | 'all') => void;
  onBackToWorkspace: () => void;
  onOpenOutfit: (outfitId: string) => void;
  onCollectionsChanged: () => Promise<void>;
}

export const CollectionGridView: React.FC<CollectionGridViewProps> = ({
  collections,
  outfits,
  initialCollectionId,
  maxBudget,
  onChangeMaxBudget,
  onBackToWorkspace,
  onOpenOutfit,
  onCollectionsChanged,
}) => {
  const [activeTab, setActiveTab] = useState<string>(initialCollectionId);
  const [sortBy, setSortBy] = useState<'price-asc' | 'price-desc' | 'pieces-asc'>('price-asc');

  const [renameOpen, setRenameOpen] = useState(false);
  const [renameValue, setRenameValue] = useState('');
  const [busy, setBusy] = useState(false);

  const activeCollection =
    activeTab === 'all' ? null : collections.find((c) => c.id === activeTab) || null;

  const filtered = outfits
    .filter((o) => activeTab === 'all' || o.collection_id === activeTab)
    .filter((o) => {
      if (maxBudget === 'all') return true;
      return getOutfitMinTotal(o) <= maxBudget;
    })
    .sort((a, b) => {
      if (sortBy === 'price-asc') return getOutfitMinTotal(a) - getOutfitMinTotal(b);
      if (sortBy === 'price-desc') return getOutfitMinTotal(b) - getOutfitMinTotal(a);
      return a.items.length - b.items.length;
    });

  const handleSaveRename = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeCollection || !renameValue.trim()) return;
    setBusy(true);
    try {
      await api.updateCollection(activeCollection.id, renameValue.trim());
      setRenameOpen(false);
      await onCollectionsChanged();
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteCollection = async () => {
    if (!activeCollection) return;
    if (
      !window.confirm(
        `Delete vibe folder "${activeCollection.name}"? Outfits inside remain safe in Recents.`
      )
    ) {
      return;
    }
    setBusy(true);
    try {
      await api.deleteCollection(activeCollection.id);
      setActiveTab('all');
      await onCollectionsChanged();
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="flex flex-1 flex-col bg-[#FEF7FF]">
      {/* Contextual Collection Header */}
      <header className="sticky top-0 z-10 flex flex-wrap items-center justify-between gap-4 border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-6 py-4">
        <div className="flex items-center gap-4">
          <button
            type="button"
            onClick={onBackToWorkspace}
            className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-1.5 text-[14px] font-semibold text-[#392B51] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
          >
            <span className="material-symbols-outlined text-[18px]">arrow_back</span>
            <span>Workspace</span>
          </button>
          <div className="hidden h-5 w-px bg-[#BCAAD8]/50 sm:block" />
          <div>
            <h1 className="font-headline text-[28px] leading-none text-[#392B51]">
              {activeCollection ? activeCollection.name : 'All Saved Fits'}
            </h1>
            <p className="mt-1 text-[13px] font-medium text-[#675881]">
              Serving looks on a budget — click any fit to check prices
            </p>
          </div>
        </div>

        {activeCollection && (
          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRenameValue(activeCollection.name);
                setRenameOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-full bg-[#E9DEF8] px-4 py-2 text-[13px] font-semibold text-[#564E63] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
            >
              <span className="material-symbols-outlined text-[18px]">edit</span>
              <span>Rename</span>
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={handleDeleteCollection}
              className="inline-flex items-center gap-1 rounded-full bg-[#FFDAD6] px-3.5 py-2 text-[13px] font-semibold text-[#410002] transition-opacity hover:opacity-90"
            >
              <span className="material-symbols-outlined text-[18px]">delete</span>
              <span className="hidden sm:inline">Delete folder</span>
            </button>
          </div>
        )}
      </header>

      {/* Inline Rename Bar */}
      {renameOpen && activeCollection && (
        <form
          onSubmit={handleSaveRename}
          className="flex flex-wrap items-center gap-3 border-b border-[#BCAAD8]/40 bg-[#F9F0FF] px-6 py-3.5"
        >
          <label className="flex min-w-[220px] flex-1 items-center gap-2">
            <span className="shrink-0 text-[12px] font-semibold text-[#675881]">New name</span>
            <input
              value={renameValue}
              onChange={(e) => setRenameValue(e.target.value)}
              className="flex-1 rounded-xl border border-[#BCAAD8] bg-white px-3.5 py-1.5 text-[14px] font-medium text-[#392B51] focus:border-[#675788] focus:outline-none"
            />
          </label>
          <div className="flex items-center gap-2">
            <button
              type="submit"
              disabled={busy}
              className="rounded-full bg-[#675788] px-4 py-1.5 text-[13px] font-semibold text-[#FDF7FF]"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => setRenameOpen(false)}
              className="rounded-full bg-[#E9DEF8] px-4 py-1.5 text-[13px] font-semibold text-[#564E63]"
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      {/* Collection Switcher + Budget & Sort Filter Bar */}
      <section className="flex flex-col gap-4 px-6 pb-2 pt-6">
        <div className="flex flex-wrap items-center gap-2">
          {collections.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setActiveTab(c.id);
                setRenameOpen(false);
              }}
              className={`rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors duration-300 ${
                activeTab === c.id
                  ? 'bg-[#675788] text-[#FDF7FF]'
                  : 'bg-[#F0E3FF] text-[#392B51] hover:bg-[#D9C5FF]'
              }`}
            >
              {c.name}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setActiveTab('all');
              setRenameOpen(false);
            }}
            className={`rounded-full px-4 py-1.5 text-[12px] font-semibold transition-colors duration-300 ${
              activeTab === 'all'
                ? 'bg-[#675788] text-[#FDF7FF]'
                : 'bg-[#F0E3FF] text-[#392B51] hover:bg-[#D9C5FF]'
            }`}
          >
            All Saved Fits
          </button>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-4 rounded-2xl border border-[#BCAAD8]/30 bg-[#F9F0FF] p-4">
          <div className="flex flex-wrap items-center gap-1.5">
            <span className="mr-1 text-[12px] font-semibold text-[#675881]">Budget:</span>
            {(
              [
                ['all', 'All prices'],
                [1500, 'Under ₹1,500'],
                [2200, 'Under ₹2,200'],
                [3500, 'Under ₹3,500'],
              ] as const
            ).map(([cap, label]) => (
              <button
                key={String(cap)}
                type="button"
                onClick={() => onChangeMaxBudget(cap)}
                className={`rounded-full px-3.5 py-1.5 text-[12px] font-semibold transition-colors duration-300 ${
                  maxBudget === cap
                    ? 'bg-[#D9C5FF] text-[#4D3D6D]'
                    : 'border border-[#BCAAD8]/40 bg-white text-[#392B51] hover:border-[#675788]'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex items-center gap-3">
            <label className="flex items-center gap-2">
              <span className="text-[12px] font-semibold text-[#675881]">Sort:</span>
              <select
                value={sortBy}
                onChange={(e) =>
                  setSortBy(e.target.value as 'price-asc' | 'price-desc' | 'pieces-asc')
                }
                className="rounded-xl border border-[#BCAAD8]/60 bg-white px-3 py-1.5 text-[12px] font-semibold text-[#392B51] focus:border-[#675788] focus:outline-none"
              >
                <option value="price-asc">Lowest price first</option>
                <option value="price-desc">Highest price first</option>
                <option value="pieces-asc">Fewest pieces</option>
              </select>
            </label>
            <span className="font-mono text-[12px] font-semibold text-[#675881]">
              {filtered.length} fits
            </span>
          </div>
        </div>
      </section>

      {/* Responsive Outfit Grid */}
      <section className="flex-1 px-6 py-4">
        {filtered.length === 0 ? (
          <div className="flex flex-col items-center justify-center gap-2 rounded-2xl border border-dashed border-[#BCAAD8] p-10 text-center">
            <span className="material-symbols-outlined text-[32px] text-[#675788]">
              filter_alt_off
            </span>
            <p className="text-[14px] font-medium text-[#675881]">
              No outfits match this filter. Try raising the budget limit or dragging a fit into this vibe folder.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 items-stretch gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {filtered.map((fit) => {
              const minTotal = getOutfitMinTotal(fit);
              return (
                <button
                  key={fit.id}
                  type="button"
                  onClick={() => onOpenOutfit(fit.id)}
                  className="animate-fade-rise flex h-full flex-col overflow-hidden rounded-2xl border border-[#BCAAD8]/40 bg-white text-left transition-all duration-300 hover:-translate-y-0.5 hover:border-[#675788] hover:shadow-md"
                >
                  <div className="aspect-[3/4] w-full overflow-hidden bg-[#F5EAFF]">
                    {fit.primary_image_url ? (
                      <img
                        src={authMediaUrl(fit.primary_image_url)}
                        alt={fit.name}
                        className="h-full w-full object-cover"
                      />
                    ) : (
                      <div className="flex h-full items-center justify-center text-xs font-semibold text-[#675881]">
                        {fit.items.length} pieces
                      </div>
                    )}
                  </div>
                  <div className="flex flex-1 flex-col justify-between gap-2 p-4">
                    <h3 className="truncate text-[14px] font-semibold text-[#392B51]">
                      {fit.name}
                    </h3>
                    <div className="flex items-center justify-between gap-2 border-t border-[#BCAAD8]/30 pt-2">
                      <span className="text-[12px] font-semibold text-[#675881]">
                        {fit.items.length} pieces
                      </span>
                      <span className="font-mono rounded-full bg-[#95F8A7] px-2.5 py-0.5 text-[12px] font-semibold text-[#00210A]">
                        min {formatINR(minTotal)}
                      </span>
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
};
