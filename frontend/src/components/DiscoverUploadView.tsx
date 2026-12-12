import React, { useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Crop,
  ImagePlus,
  Loader2,
  Plus,
  Search,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { api, authMediaUrl } from '../api';
import {
  ITEM_CATEGORIES,
  OUTFIT_CATEGORIES,
  type AnalyzeUploadResponse,
  type BoundingBox,
  type DetectedItemDraft,
  type Outfit,
  type OutfitCategory,
} from '../types';
import { ImageCropModal } from './ImageCropModal';
import { ProductDiscoveryDrawer } from './ProductDiscoveryDrawer';

interface DiscoverUploadViewProps {
  onOutfitCreated: (outfit: Outfit) => void;
  onWishlistChanged: () => void;
}

export const DiscoverUploadView: React.FC<DiscoverUploadViewProps> = ({
  onOutfitCreated,
  onWishlistChanged,
}) => {
  const [dragging, setDragging] = useState(false);
  const [analyzing, setAnalyzing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [analysis, setAnalysis] = useState<AnalyzeUploadResponse | null>(null);
  const [drafts, setDrafts] = useState<DetectedItemDraft[]>([]);
  const [outfitName, setOutfitName] = useState('');
  const [outfitCategory, setOutfitCategory] = useState<string>('Casual');
  const [budgetInr, setBudgetInr] = useState('');

  // Crop modal for draft item or adding a new manual crop item
  const [cropIndex, setCropIndex] = useState<number | 'new' | null>(null);
  // Discovery drawer for a draft item (pre-save browsing)
  const [searchDraft, setSearchDraft] = useState<DetectedItemDraft | null>(null);

  const handleFile = async (file: File) => {
    const validTypes = ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'];
    if (!validTypes.includes(file.type.toLowerCase())) {
      setError('Unsupported file format. Please upload a JPG, PNG, or WEBP image.');
      return;
    }
    if (file.size > 12 * 1024 * 1024) {
      setError('Image exceeds the 12 MB upload limit.');
      return;
    }

    setAnalyzing(true);
    setError(null);
    try {
      const res = await api.analyzeUpload(file);
      setAnalysis(res);
      setDrafts(res.detected_items);
      setOutfitName(res.suggested_name || 'Inspired Look');
      setOutfitCategory(res.suggested_category || 'Casual');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setAnalyzing(false);
    }
  };

  const updateDraft = (index: number, patch: Partial<DetectedItemDraft>) => {
    setDrafts((prev) =>
      prev.map((d, i) => {
        if (i !== index) return d;
        const next = { ...d, ...patch };
        if (patch.category && patch.category !== 'Uncertain' && patch.uncertain === undefined) {
          next.uncertain = false;
          next.uncertainty_reason = null;
        }
        return next;
      })
    );
  };

  const removeDraft = (index: number) => {
    setDrafts((prev) => prev.filter((_, i) => i !== index));
  };

  const addBlankDraft = (bbox?: BoundingBox) => {
    setDrafts((prev) => [
      ...prev,
      {
        category: 'Top',
        label: bbox ? 'Manually cropped piece' : 'New clothing piece',
        color: '',
        pattern: 'Solid',
        style: 'Casual',
        uncertain: false,
        bbox: bbox || null,
        crop_url: null,
      },
    ]);
  };

  const handleSaveToMyFits = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!analysis) return;
    setSaving(true);
    setError(null);
    try {
      const created = await api.createOutfit({
        name: outfitName.trim() || 'Inspired Look',
        category: outfitCategory ? (outfitCategory as OutfitCategory) : null,
        primary_image_id: analysis.image.id,
        budget_inr: budgetInr.trim() ? Number(budgetInr) : null,
        items: drafts.map((d) => ({
          source_image_id: analysis.image.id,
          category: d.category,
          label: d.label.trim() || d.category,
          color: d.color || null,
          pattern: d.pattern || null,
          style: d.style || null,
          uncertain: d.uncertain,
          uncertainty_reason: d.uncertainty_reason || null,
          bbox: d.bbox || null,
          manual_crop: Boolean((d as DetectedItemDraft & { manualCrop?: boolean }).manualCrop),
        })),
      });
      onOutfitCreated(created);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not save outfit.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-headline text-[32px] leading-tight text-[#392B51]">
            Studio Upload &amp; AI Breakdown
          </h1>
          <p className="mt-1 text-sm font-medium text-[#675881]">
            Upload an outfit screenshot or photo to break it into editable pieces, crop regions, and compare Indian retailers.
          </p>
        </div>
        {analysis && (
          <button
            type="button"
            onClick={() => {
              setAnalysis(null);
              setDrafts([]);
              setError(null);
            }}
            className="rounded-full bg-[#E9DEF8] px-4 py-2 text-xs font-semibold text-[#564E63] hover:bg-[#D9C5FF]"
          >
            Upload another photo
          </button>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-[#7A2E45]/25 bg-[#7A2E45]/8 px-4 py-3 text-xs text-[#7A2E45]">
          {error}
        </div>
      )}

      {!analysis ? (
        <label
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            const f = e.dataTransfer.files?.[0];
            if (f) handleFile(f);
          }}
          className={`flex cursor-pointer flex-col items-center justify-center rounded-2xl border-2 border-dashed px-6 py-16 text-center transition ${
            dragging
              ? 'border-[#4E3E66] bg-[#4E3E66]/6'
              : 'border-[#D8D1C7] bg-white hover:border-[#4E3E66]/50'
          }`}
        >
          <input
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="hidden"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFile(f);
            }}
          />
          {analyzing ? (
            <div className="space-y-3">
              <Loader2 className="mx-auto h-9 w-9 animate-spin text-[#4E3E66]" />
              <p className="text-sm font-semibold text-[#1B1917]">
                Inspecting outfit pieces with AI Vision...
              </p>
              <p className="text-xs text-[#6E6A65]">
                Detecting tops, bottoms, outerwear, footwear, bags, and accessories
              </p>
            </div>
          ) : (
            <div className="max-w-md space-y-3">
              <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-[#4E3E66]/10 text-[#4E3E66]">
                <Upload className="h-5 w-5" />
              </div>
              <p className="text-base font-semibold text-[#1B1917]">
                Drop an outfit screenshot or click to browse
              </p>
              <p className="text-xs leading-relaxed text-[#6E6A65]">
                Accepts JPG, PNG, and WEBP up to 12 MB. Your photos stay private to your account, and you can edit labels, crop missing pieces, or save without products.
              </p>
            </div>
          )}
        </label>
      ) : (
        <div className="grid gap-6 lg:grid-cols-12">
          {/* Original Inspiration Image */}
          <div className="space-y-3 lg:col-span-5">
            <div className="rounded-2xl border border-[#E7E2DA] bg-white p-4">
              <div className="mb-2.5 flex items-center justify-between">
                <h3 className="text-xs font-semibold uppercase tracking-wider text-[#6E6A65]">
                  Uploaded Inspiration
                </h3>
                <button
                  type="button"
                  onClick={() => setCropIndex('new')}
                  className="inline-flex items-center gap-1 rounded-lg border border-[#DCD5CA] px-2.5 py-1 text-[11px] font-medium text-[#4E3E66] hover:bg-[#F5F1EA]"
                >
                  <Crop className="h-3 w-3" />
                  Manual crop item
                </button>
              </div>
              <div className="overflow-hidden rounded-xl border border-[#EFEAE2] bg-[#FAF8F5]">
                <img
                  src={authMediaUrl(analysis.image.image_url)}
                  alt="Uploaded outfit"
                  className="max-h-[520px] w-full object-contain"
                />
              </div>
              {analysis.image.ai_summary && (
                <p className="mt-3 text-xs text-[#6E6A65]">{analysis.image.ai_summary}</p>
              )}
            </div>
          </div>

          {/* Editable Breakdown & Save to My Fits */}
          <div className="space-y-4 lg:col-span-7">
            {analysis.ai_warning && (
              <div className="flex items-start gap-2.5 rounded-xl border border-[#8A5A1E]/30 bg-[#8A5A1E]/8 p-3.5 text-xs text-[#8A5A1E]">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                <div>
                  <p className="font-semibold">AI breakdown fallback active</p>
                  <p className="mt-0.5">{analysis.ai_warning}</p>
                </div>
              </div>
            )}

            <form
              onSubmit={handleSaveToMyFits}
              className="space-y-4 rounded-2xl border border-[#E7E2DA] bg-white p-5"
            >
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 text-[#4E3E66]" />
                <h3 className="text-sm font-semibold text-[#1B1917]">
                  Name & organize this look
                </h3>
              </div>

              <div className="grid gap-3 sm:grid-cols-3">
                <div className="sm:col-span-1">
                  <label className="mb-1 block text-[11px] font-medium text-[#6E6A65]">
                    Custom name
                  </label>
                  <input
                    required
                    value={outfitName}
                    onChange={(e) => setOutfitName(e.target.value)}
                    placeholder="e.g. Linen Brunch Fit"
                    className="w-full rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
                  />
                </div>
                <div>
                  <label className="mb-1 block text-[11px] font-medium text-[#6E6A65]">
                    Category (optional)
                  </label>
                  <select
                    value={outfitCategory}
                    onChange={(e) => setOutfitCategory(e.target.value)}
                    className="w-full rounded-lg border border-[#DCD5CA] bg-white px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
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
                  <label className="mb-1 block text-[11px] font-medium text-[#6E6A65]">
                    Overall budget (₹)
                  </label>
                  <input
                    type="number"
                    min={0}
                    value={budgetInr}
                    onChange={(e) => setBudgetInr(e.target.value)}
                    placeholder="e.g. 3500"
                    className="w-full rounded-lg border border-[#DCD5CA] px-3 py-2 text-sm focus:border-[#4E3E66] focus:outline-none"
                  />
                </div>
              </div>

              {/* Detected / Editable Pieces */}
              <div className="space-y-3 border-t border-[#EFEAE2] pt-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h4 className="text-xs font-semibold uppercase tracking-wider text-[#6E6A65]">
                    Review & edit pieces ({drafts.length})
                  </h4>
                  <div className="flex gap-2">
                    <button
                      type="button"
                      onClick={() => setCropIndex('new')}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCD5CA] px-2.5 py-1 text-xs font-medium text-[#1B1917] hover:bg-[#F3EFE8]"
                    >
                      <ImagePlus className="h-3.5 w-3.5 text-[#4E3E66]" />
                      Crop missing piece
                    </button>
                    <button
                      type="button"
                      onClick={() => addBlankDraft()}
                      className="inline-flex items-center gap-1 rounded-lg border border-[#DCD5CA] px-2.5 py-1 text-xs font-medium text-[#1B1917] hover:bg-[#F3EFE8]"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Add item
                    </button>
                  </div>
                </div>

                {drafts.length === 0 ? (
                  <p className="rounded-xl border border-dashed border-[#DCD5CA] bg-[#FAF8F5] p-6 text-center text-xs text-[#6E6A65]">
                    No items listed yet. Click "Crop missing piece" or "Add item" above, or save this look now and add pieces later.
                  </p>
                ) : (
                  <div className="space-y-3">
                    {drafts.map((item, idx) => (
                      <div
                        key={idx}
                        className={`rounded-xl border p-3.5 ${
                          item.uncertain
                            ? 'border-[#8A5A1E]/35 bg-[#8A5A1E]/5'
                            : 'border-[#E7E2DA] bg-[#FAF8F5]'
                        }`}
                      >
                        <div className="flex flex-col gap-3 sm:flex-row">
                          {item.crop_url && (
                            <img
                              src={authMediaUrl(item.crop_url)}
                              alt={item.label}
                              className="h-20 w-20 shrink-0 rounded-lg border border-[#E5DFD6] bg-white object-cover"
                            />
                          )}

                          <div className="flex-1 space-y-2">
                            {item.uncertain && (
                              <div className="flex items-center gap-1.5 text-[11px] font-medium text-[#8A5A1E]">
                                <AlertTriangle className="h-3.5 w-3.5" />
                                <span>
                                  Uncertain detection — choose the right category or edit label
                                  {item.uncertainty_reason ? ` (${item.uncertainty_reason})` : ''}
                                </span>
                              </div>
                            )}
                            <div className="grid gap-2 sm:grid-cols-3">
                              <select
                                value={item.category}
                                onChange={(e) =>
                                  updateDraft(idx, { category: e.target.value })
                                }
                                className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs"
                              >
                                {ITEM_CATEGORIES.map((c) => (
                                  <option key={c} value={c}>
                                    {c}
                                  </option>
                                ))}
                              </select>
                              <input
                                value={item.label}
                                onChange={(e) =>
                                  updateDraft(idx, { label: e.target.value })
                                }
                                placeholder="Item description"
                                className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs sm:col-span-2"
                              />
                              <input
                                value={item.color || ''}
                                onChange={(e) =>
                                  updateDraft(idx, { color: e.target.value })
                                }
                                placeholder="Colour"
                                className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs"
                              />
                              <input
                                value={item.pattern || ''}
                                onChange={(e) =>
                                  updateDraft(idx, { pattern: e.target.value })
                                }
                                placeholder="Pattern"
                                className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs"
                              />
                              <input
                                value={item.style || ''}
                                onChange={(e) =>
                                  updateDraft(idx, { style: e.target.value })
                                }
                                placeholder="Style"
                                className="rounded-lg border border-[#DCD5CA] bg-white px-2.5 py-1.5 text-xs"
                              />
                            </div>

                            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => setCropIndex(idx)}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#DCD5CA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#1B1917] hover:bg-[#F3EFE8]"
                                >
                                  <Crop className="h-3 w-3 text-[#4E3E66]" />
                                  {item.bbox ? 'Adjust crop' : 'Crop on photo'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setSearchDraft(item)}
                                  className="inline-flex items-center gap-1 rounded-md border border-[#DCD5CA] bg-white px-2.5 py-1 text-[11px] font-medium text-[#4E3E66] hover:bg-[#F3EFE8]"
                                >
                                  <Search className="h-3 w-3" />
                                  Preview products
                                </button>
                              </div>
                              <button
                                type="button"
                                onClick={() => removeDraft(idx)}
                                className="inline-flex items-center gap-1 text-[11px] font-medium text-[#7A2E45] hover:underline"
                              >
                                <Trash2 className="h-3 w-3" />
                                Remove
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#EFEAE2] pt-4">
                <span className="text-xs text-[#6E6A65]">
                  Saves to My Fits even before choosing products — you can pick alternatives inside the look editor.
                </span>
                <button
                  type="submit"
                  disabled={saving}
                  className="inline-flex items-center gap-2 rounded-full bg-[#675788] px-5 py-2.5 text-xs font-semibold text-[#FDF7FF] hover:opacity-90 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  {saving ? 'Saving...' : 'Save look & compare prices'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {cropIndex !== null && analysis && (
        <ImageCropModal
          imageUrl={analysis.image.image_url}
          initialBox={cropIndex === 'new' ? null : drafts[cropIndex]?.bbox}
          onClose={() => setCropIndex(null)}
          onConfirm={(bbox) => {
            if (cropIndex === 'new') {
              setDrafts((prev) => [
                ...prev,
                {
                  category: 'Top',
                  label: 'Manually cropped piece',
                  color: '',
                  pattern: 'Solid',
                  style: 'Casual',
                  uncertain: false,
                  bbox,
                  crop_url: null,
                  manualCrop: true,
                } as DetectedItemDraft,
              ]);
            } else {
              updateDraft(cropIndex, { bbox, manualCrop: true } as Partial<DetectedItemDraft>);
            }
            setCropIndex(null);
          }}
        />
      )}

      {searchDraft && (
        <ProductDiscoveryDrawer
          initialQuery={searchDraft.label}
          initialCategory={searchDraft.category}
          initialColor={searchDraft.color}
          initialPattern={searchDraft.pattern}
          initialStyle={searchDraft.style}
          onClose={() => setSearchDraft(null)}
          onSavedToWishlist={() => onWishlistChanged()}
        />
      )}
    </div>
  );
};
