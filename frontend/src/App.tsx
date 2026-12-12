import React, { useCallback, useEffect, useRef, useState } from 'react';
import { api, authMediaUrl, getStoredToken, setStoredToken } from './api';
import { AuthScreen } from './components/AuthScreen';
import { CollectionGridView } from './components/CollectionGridView';
import { DiscoverUploadView } from './components/DiscoverUploadView';
import { FitBestieSidebar } from './components/FitBestieSidebar';
import { OutfitEditorView } from './components/OutfitEditorView';
import { SettingsView } from './components/SettingsView';
import { WishlistView } from './components/WishlistView';
import {
  formatINR,
  getOutfitMinTotal,
  type AssistantCommandResponse,
  type ChatMessage,
  type Collection,
  type Outfit,
  type UploadedImage,
  type User,
  type WishlistItem,
} from './types';

type MainView =
  | { kind: 'workspace' }
  | { kind: 'grid'; collectionId: string | 'all' }
  | { kind: 'detail'; outfitId: string }
  | { kind: 'upload' }
  | { kind: 'wishlist' }
  | { kind: 'settings' };

const INITIAL_MESSAGES: ChatMessage[] = [
  {
    id: 'welcome-1',
    sender: 'assistant',
    text: "Hey, I'm Nila — attach your fit pic below and tell me where to file it or what to name it. I'll compare Meesho, Flipkart, Amazon, Trends, and Nykaa so we slay on a budget.",
  },
];

export function App() {
  const [user, setUser] = useState<User | null>(null);
  const [authChecked, setAuthChecked] = useState(false);

  const [view, setView] = useState<MainView>({ kind: 'workspace' });
  const [collections, setCollections] = useState<Collection[]>([]);
  const [outfits, setOutfits] = useState<Outfit[]>([]);
  const [wishlist, setWishlist] = useState<WishlistItem[]>([]);
  const [uploads, setUploads] = useState<UploadedImage[]>([]);
  const [loadingData, setLoadingData] = useState(false);

  // Inline New Vibe Folder bar
  const [newColOpen, setNewColOpen] = useState(false);
  const [newColName, setNewColName] = useState('');

  // Drag & drop fit cards + direct image upload
  const [draggedFitId, setDraggedFitId] = useState<string | null>(null);
  const [dropHoverTarget, setDropHoverTarget] = useState<string | null>(null);
  const [uploadingToRail, setUploadingToRail] = useState(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const multiUploadRef = useRef<HTMLInputElement>(null);

  // Grid budget filter (can also be controlled by Fit Bestie)
  const [gridMaxBudget, setGridMaxBudget] = useState<number | 'all'>('all');

  // Fit Bestie chat state & mobile expansion
  const [chatMessages, setChatMessages] = useState<ChatMessage[]>(INITIAL_MESSAGES);
  const [mobileAiOpen, setMobileAiOpen] = useState(false);

  const loadWorkspaceData = useCallback(async () => {
    setLoadingData(true);
    try {
      const [cols, allFits, allWl, allUp] = await Promise.all([
        api.listCollections(),
        api.listOutfits(),
        api.listWishlist(),
        api.listUploads(),
      ]);
      setCollections(cols);
      setOutfits(allFits);
      setWishlist(allWl);
      setUploads(allUp);
    } catch {
      // handled cleanly in individual actions
    } finally {
      setLoadingData(false);
    }
  }, []);

  useEffect(() => {
    const token = getStoredToken();
    if (!token) {
      setAuthChecked(true);
      return;
    }
    api
      .getAccount()
      .then((u) => {
        setUser(u);
        return loadWorkspaceData();
      })
      .catch(() => {
        setStoredToken(null);
        setUser(null);
      })
      .finally(() => setAuthChecked(true));
  }, [loadWorkspaceData]);

  const handleLogout = () => {
    setStoredToken(null);
    setUser(null);
    setCollections([]);
    setOutfits([]);
    setWishlist([]);
    setUploads([]);
    setChatMessages(INITIAL_MESSAGES);
    setView({ kind: 'workspace' });
  };

  const handleRailFilesUpload = async (files: FileList | null, targetCollectionId: string | null) => {
    if (!files || files.length === 0) return;
    const validFiles = Array.from(files).filter((f) =>
      ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(f.type.toLowerCase())
    );
    if (validFiles.length === 0) {
      setUploadError('Please upload JPG, PNG, or WEBP images.');
      return;
    }
    setUploadingToRail(true);
    setUploadError(null);
    try {
      for (const file of validFiles) {
        const analyzed = await api.analyzeUpload(file);
        await api.createOutfit({
          name: analyzed.suggested_name || file.name.replace(/\.[^.]+$/, '') || 'Your Fit Pic',
          category: analyzed.suggested_category || 'Casual',
          collection_id: targetCollectionId,
          primary_image_id: analyzed.image.id,
          items: analyzed.detected_items.map((d) => ({
            source_image_id: analyzed.image.id,
            category: d.category,
            label: d.label,
            color: d.color,
            pattern: d.pattern,
            style: d.style,
            uncertain: d.uncertain,
            uncertainty_reason: d.uncertainty_reason,
            bbox: d.bbox,
          })),
        });
      }
      await loadWorkspaceData();
    } catch (err) {
      setUploadError(err instanceof Error ? err.message : 'Upload failed.');
    } finally {
      setUploadingToRail(false);
    }
  };

  const handleMoveFitToTarget = async (fitId: string, target: 'recents' | string) => {
    const clearCol = target === 'recents';
    await api.updateOutfit(fitId, {
      collection_id: clearCol ? undefined : target,
      clear_collection: clearCol,
    });
    await loadWorkspaceData();
  };

  const handleCreateCollection = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newColName.trim()) return;
    await api.createCollection(newColName.trim());
    setNewColName('');
    setNewColOpen(false);
    await loadWorkspaceData();
  };

  const scrollRail = (railId: string, dir: -1 | 1) => {
    const el = document.getElementById(railId);
    if (el) el.scrollBy({ left: dir * 240, behavior: 'smooth' });
  };

  const handleAssistantResult = async (res: AssistantCommandResponse) => {
    if (res.filter_max_budget !== null && res.filter_max_budget !== undefined) {
      setGridMaxBudget(res.filter_max_budget);
    }
    if (res.reset_filters) {
      setGridMaxBudget('all');
    }
    await loadWorkspaceData();
  };

  if (!authChecked) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-[#FEF7FF] text-sm font-medium text-[#675881]">
        Loading FitVault...
      </div>
    );
  }

  if (!user) {
    return (
      <AuthScreen
        onAuthenticated={async (auth) => {
          setStoredToken(auth.access_token);
          setUser(auth.user);
          await loadWorkspaceData();
        }}
      />
    );
  }

  const activeOutfit =
    view.kind === 'detail' ? outfits.find((o) => o.id === view.outfitId) || null : null;

  const sidebarMode =
    view.kind === 'detail'
      ? 'detail'
      : view.kind === 'grid'
      ? 'grid'
      : view.kind === 'workspace'
      ? 'workspace'
      : 'other';

  const renderFitCard = (fit: Outfit) => {
    const minTotal = getOutfitMinTotal(fit);
    return (
      <div
        key={fit.id}
        role="button"
        tabIndex={0}
        draggable
        onClick={() => setView({ kind: 'detail', outfitId: fit.id })}
        onKeyDown={(e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            setView({ kind: 'detail', outfitId: fit.id });
          }
        }}
        onDragStart={(e) => {
          setDraggedFitId(fit.id);
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => {
          setDraggedFitId(null);
          setDropHoverTarget(null);
        }}
        className={`group w-44 shrink-0 cursor-pointer overflow-hidden rounded-2xl border border-[#BCAAD8]/40 bg-white transition-all duration-300 hover:-translate-y-0.5 hover:border-[#675788] hover:shadow-md ${
          draggedFitId === fit.id ? 'opacity-50' : ''
        }`}
      >
        <div className="relative aspect-[3/4] overflow-hidden bg-[#F5EAFF]">
          {fit.primary_image_url ? (
            <img
              src={authMediaUrl(fit.primary_image_url)}
              alt={fit.name}
              className="pointer-events-none h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full items-center justify-center text-xs font-semibold text-[#675881]">
              {fit.items.length} pieces
            </div>
          )}
          <span
            className="absolute right-2 top-2 flex h-7 w-7 items-center justify-center rounded-full bg-white/90 text-[#392B51] opacity-0 transition-opacity duration-300 group-hover:opacity-100"
            title="Drag to move"
          >
            <span className="material-symbols-outlined text-[16px]">drag_indicator</span>
          </span>
        </div>
        <div className="p-2.5">
          <h3 className="truncate text-[14px] font-bold text-[#392B51]">{fit.name}</h3>
          <div className="mt-1 flex items-center justify-between gap-1">
            <span className="text-[12px] font-semibold text-[#675881]">
              {fit.items.length} pieces
            </span>
            <span className="font-mono text-[12px] font-semibold text-[#675788]">
              min {formatINR(minTotal)}
            </span>
          </div>
        </div>
      </div>
    );
  };

  // Recents shows all outfits (newest first) so user always sees latest uploads, while Collections organize them into vibe rails
  const recentsOutfits = outfits;

  return (
    <div className="flex min-h-screen flex-col bg-[#FEF7FF] lg:flex-row">
      {/* LEFT MAIN WINDOW */}
      <div className="flex min-w-0 flex-1 flex-col bg-[#FEF7FF]">
        {/* Mobile Sticky Top Command Bar (matches fitvault_workspace_mobile) */}
        <div className="sticky top-0 z-20 flex flex-col gap-2 border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-4 py-3 lg:hidden">
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setView({ kind: 'workspace' })}
              className="flex items-center gap-2 text-left"
            >
              <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-xl bg-[#675788] text-[#FDF7FF]">
                <span className="material-symbols-outlined text-[18px]">checkroom</span>
              </div>
              <div>
                <span className="font-headline block text-[24px] leading-none text-[#392B51]">
                  FitVault
                </span>
                <span className="text-[11px] font-semibold text-[#675881]">
                  Serving looks · no gatekeeping
                </span>
              </div>
            </button>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setView({ kind: 'wishlist' })}
                className="rounded-full bg-[#E9DEF8] px-3 py-1.5 text-[11px] font-semibold text-[#564E63]"
              >
                Wishlist ({wishlist.length})
              </button>
              <button
                type="button"
                onClick={() => setView({ kind: 'settings' })}
                className="flex h-8 w-8 items-center justify-center rounded-full bg-[#F0E3FF] text-[#392B51]"
                aria-label="Settings"
              >
                <span className="material-symbols-outlined text-[18px]">settings</span>
              </button>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setMobileAiOpen((v) => !v)}
            className="flex w-full items-center justify-between gap-2 rounded-full border border-[#BCAAD8]/50 bg-[#F0E3FF] px-4 py-2 text-left transition-colors hover:border-[#675788]"
          >
            <span className="flex min-w-0 items-center gap-2">
              <span
                className="material-symbols-outlined shrink-0 text-[18px] text-[#675788]"
                style={{ fontVariationSettings: "'FILL' 1" }}
              >
                auto_awesome
              </span>
              <span className="truncate text-[13px] font-medium text-[#675881]">
                Drop a fit pic or ask Nila...
              </span>
            </span>
            <span className="material-symbols-outlined shrink-0 text-[18px] text-[#675788]">
              add_photo_alternate
            </span>
          </button>
        </div>

        {/* Mobile Expandable Fit Bestie Drawer (pushes main workspace down) */}
        <FitBestieSidebar
          variant="mobile"
          messages={chatMessages}
          onPushMessages={(msgs) => setChatMessages((prev) => [...prev, ...msgs])}
          activeMode={sidebarMode}
          activeOutfitId={activeOutfit?.id || null}
          activeOutfitName={activeOutfit?.name || null}
          activeCollectionId={view.kind === 'grid' && view.collectionId !== 'all' ? view.collectionId : null}
          recentUploads={uploads}
          onCommandApplied={handleAssistantResult}
          mobileExpanded={mobileAiOpen}
          onMobileToggle={setMobileAiOpen}
        />

        {/* Render Active Left-Pane View */}
        {view.kind === 'workspace' && (
          <main className="flex flex-1 flex-col">
            {/* Desktop Workspace Header */}
            <header className="sticky top-0 z-10 hidden flex-wrap items-center justify-between gap-4 border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-6 py-4 lg:flex">
              <div className="flex items-center gap-4">
                <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#675788] text-[#FDF7FF]">
                  <span className="material-symbols-outlined text-[20px]">checkroom</span>
                </div>
                <div>
                  <h1 className="font-headline text-[28px] leading-none text-[#392B51]">
                    FitVault
                  </h1>
                  <p className="mt-1 text-[13px] font-medium text-[#675881]">
                    Serving looks &amp; no gatekeeping — drop your fit pics or compare prices
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => setView({ kind: 'upload' })}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-2 text-[13px] font-semibold text-[#392B51] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
                >
                  <span className="material-symbols-outlined text-[18px]">crop</span>
                  <span>Studio upload &amp; crop</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView({ kind: 'wishlist' })}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-2 text-[13px] font-semibold text-[#392B51] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
                >
                  <span className="material-symbols-outlined text-[18px]">bookmark</span>
                  <span>Wishlist ({wishlist.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => setView({ kind: 'settings' })}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-3.5 py-2 text-[13px] font-semibold text-[#392B51] transition-colors duration-300 hover:bg-[#D9C5FF]"
                  title="Settings & Privacy"
                >
                  <span className="material-symbols-outlined text-[18px]">settings</span>
                </button>
                <button
                  type="button"
                  onClick={() => multiUploadRef.current?.click()}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#E9DEF8] px-4 py-2 text-[13px] font-semibold text-[#564E63] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
                >
                  <span className="material-symbols-outlined text-[18px]">add_photo_alternate</span>
                  <span>Upload fit pics</span>
                </button>
                <button
                  type="button"
                  onClick={() => setNewColOpen((v) => !v)}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#D9C5FF] px-4 py-2 text-[13px] font-semibold text-[#4D3D6D] transition-colors duration-300 hover:bg-[#675788] hover:text-[#FDF7FF]"
                >
                  <span className="material-symbols-outlined text-[18px]">create_new_folder</span>
                  <span>New vibe folder</span>
                </button>
              </div>
            </header>

            {/* Mobile Quick Action Row */}
            <div className="flex flex-wrap items-center gap-2 border-b border-[#BCAAD8]/30 bg-[#F9F0FF] px-4 py-2.5 lg:hidden">
              <button
                type="button"
                onClick={() => multiUploadRef.current?.click()}
                className="inline-flex items-center gap-1 rounded-full bg-[#675788] px-3.5 py-1.5 text-[12px] font-semibold text-[#FDF7FF]"
              >
                <span className="material-symbols-outlined text-[16px]">add_photo_alternate</span>
                Upload fit pics
              </button>
              <button
                type="button"
                onClick={() => setView({ kind: 'upload' })}
                className="inline-flex items-center gap-1 rounded-full bg-white px-3.5 py-1.5 text-[12px] font-semibold text-[#392B51] border border-[#BCAAD8]/50"
              >
                <span className="material-symbols-outlined text-[16px]">crop</span>
                Crop &amp; edit
              </button>
              <button
                type="button"
                onClick={() => setNewColOpen((v) => !v)}
                className="inline-flex items-center gap-1 rounded-full bg-[#D9C5FF] px-3.5 py-1.5 text-[12px] font-semibold text-[#4D3D6D]"
              >
                <span className="material-symbols-outlined text-[16px]">create_new_folder</span>
                Vibe folder
              </button>
            </div>

            {/* Inline New Collection Bar */}
            {newColOpen && (
              <form
                onSubmit={handleCreateCollection}
                className="animate-fade-rise flex flex-wrap items-center gap-3 border-b border-[#BCAAD8]/40 bg-[#F9F0FF] px-6 py-3.5"
              >
                <label className="flex min-w-[240px] flex-1 items-center gap-2.5">
                  <span className="shrink-0 text-[12px] font-semibold text-[#675881]">
                    Collection name
                  </span>
                  <input
                    autoFocus
                    value={newColName}
                    onChange={(e) => setNewColName(e.target.value)}
                    placeholder="e.g. Main Character Energy"
                    className="flex-1 rounded-xl border border-[#BCAAD8] bg-white px-3.5 py-1.5 text-[14px] text-[#392B51] focus:border-[#675788] focus:outline-none"
                  />
                </label>
                <div className="flex items-center gap-2">
                  <button
                    type="submit"
                    className="rounded-full bg-[#675788] px-4 py-1.5 text-[13px] font-semibold text-[#FDF7FF]"
                  >
                    Create
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setNewColOpen(false);
                      setNewColName('');
                    }}
                    className="rounded-full bg-[#E9DEF8] px-4 py-1.5 text-[13px] font-semibold text-[#564E63]"
                  >
                    Cancel
                  </button>
                </div>
              </form>
            )}

            {/* Main Scrollable Board */}
            <div className="flex flex-1 flex-col gap-8 px-4 py-6 sm:px-6">
              {uploadError && (
                <div className="rounded-xl bg-[#FFDAD6] px-4 py-3 text-[12px] font-semibold text-[#410002]">
                  {uploadError}
                </div>
              )}

              <input
                ref={multiUploadRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                multiple
                className="sr-only"
                onChange={(e) => {
                  handleRailFilesUpload(e.target.files, null);
                  e.target.value = '';
                }}
              />

              {/* RECENTS RAIL */}
              <section className="animate-fade-rise rounded-2xl border border-[#BCAAD8]/30 bg-[#F9F0FF] p-4">
                <div className="mb-4 flex items-center justify-between gap-4">
                  <div className="flex items-center gap-2">
                    <span className="material-symbols-outlined text-[20px] text-[#675788]">
                      history
                    </span>
                    <h2 className="font-headline text-[26px] leading-none text-[#392B51]">
                      Recents
                    </h2>
                    <span className="font-mono rounded-full bg-[#E9DEF8] px-2.5 py-0.5 text-[12px] font-semibold text-[#564E63]">
                      {recentsOutfits.length} fits
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <span className="mr-2 hidden text-[13px] font-medium text-[#675881] sm:inline">
                      Drop your pics or drag into a vibe folder
                    </span>
                    <button
                      type="button"
                      onClick={() => scrollRail('recents-rail', -1)}
                      aria-label="Slide recents left"
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[#BCAAD8]/40 bg-white text-[#392B51] transition-colors hover:bg-[#D9C5FF]"
                    >
                      <span className="material-symbols-outlined text-[18px]">chevron_left</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => scrollRail('recents-rail', 1)}
                      aria-label="Slide recents right"
                      className="flex h-8 w-8 items-center justify-center rounded-full border border-[#BCAAD8]/40 bg-white text-[#392B51] transition-colors hover:bg-[#D9C5FF]"
                    >
                      <span className="material-symbols-outlined text-[18px]">chevron_right</span>
                    </button>
                  </div>
                </div>

                <div
                  id="recents-rail"
                  onDragOver={(e) => {
                    e.preventDefault();
                    setDropHoverTarget('recents');
                  }}
                  onDragLeave={() => setDropHoverTarget(null)}
                  onDrop={(e) => {
                    e.preventDefault();
                    setDropHoverTarget(null);
                    if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                      handleRailFilesUpload(e.dataTransfer.files, null);
                    } else if (draggedFitId) {
                      handleMoveFitToTarget(draggedFitId, 'recents');
                    }
                  }}
                  className={`rail-scroll flex min-h-[260px] flex-row gap-4 overflow-x-auto rounded-xl pb-2 transition-colors ${
                    dropHoverTarget === 'recents'
                      ? 'bg-[#D9C5FF]/25 ring-2 ring-dashed ring-[#675788]'
                      : ''
                  }`}
                >
                  {/* Drop your fit pics card */}
                  <button
                    type="button"
                    disabled={uploadingToRail}
                    onClick={() => multiUploadRef.current?.click()}
                    className="flex w-44 shrink-0 flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-[#675788]/50 bg-[#D9C5FF]/25 p-4 text-center transition-colors duration-300 hover:bg-[#D9C5FF]/45"
                  >
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-[#675788] text-[#FDF7FF]">
                      <span className="material-symbols-outlined text-[22px]">
                        {uploadingToRail ? 'hourglass_top' : 'add_photo_alternate'}
                      </span>
                    </span>
                    <span className="text-[15px] font-bold text-[#392B51]">
                      {uploadingToRail ? 'Analyzing...' : 'Drop your fit pics'}
                    </span>
                    <span className="text-[12px] font-medium text-[#675881]">
                      Your photos show up first — AI detects pieces &amp; prices
                    </span>
                    <span className="font-mono rounded-full bg-white px-3 py-1 text-[11px] font-semibold text-[#675788]">
                      + Add photos
                    </span>
                  </button>

                  {loadingData && recentsOutfits.length === 0 ? (
                    <div className="flex items-center px-6 text-sm text-[#675881]">
                      Loading your fits...
                    </div>
                  ) : (
                    recentsOutfits.map((fit) => renderFitCard(fit))
                  )}
                </div>
              </section>

              {/* VIBE FOLDER / COLLECTION RAILS */}
              <div className="flex flex-col gap-6">
                {collections.length === 0 ? (
                  <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-dashed border-[#BCAAD8] bg-[#F9F0FF]/60 px-5 py-4">
                    <div className="flex items-center gap-3">
                      <span className="material-symbols-outlined text-[22px] text-[#675788]">
                        folder_special
                      </span>
                      <div>
                        <p className="text-[13px] font-semibold text-[#392B51]">
                          No vibe folders yet
                        </p>
                        <p className="text-[12px] text-[#675881]">
                          Create a folder above or tell Nila &ldquo;add this to Winter&rdquo; to organize looks your way.
                        </p>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setNewColOpen(true)}
                      className="rounded-full bg-[#D9C5FF] px-4 py-1.5 text-[12px] font-semibold text-[#4D3D6D] hover:bg-[#675788] hover:text-[#FDF7FF]"
                    >
                      + New vibe folder
                    </button>
                  </div>
                ) : (
                  collections.map((col) => {
                  const colOutfits = outfits.filter((o) => o.collection_id === col.id);
                  const railId = `rail-${col.id}`;
                  return (
                    <section
                      key={col.id}
                      className="animate-fade-rise rounded-2xl border border-[#BCAAD8]/30 bg-[#F9F0FF] p-4"
                    >
                      <div className="mb-4 flex items-center justify-between gap-4">
                        <div className="flex items-center gap-2">
                          <span className="material-symbols-outlined text-[20px] text-[#675788]">
                            folder_special
                          </span>
                          <h2 className="font-headline text-[26px] leading-none text-[#392B51]">
                            {col.name}
                          </h2>
                          <span className="font-mono rounded-full bg-[#D9C5FF] px-2.5 py-0.5 text-[12px] font-semibold text-[#4D3D6D]">
                            {colOutfits.length} fits
                          </span>
                        </div>

                        <div className="flex items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => setView({ kind: 'grid', collectionId: col.id })}
                            className="mr-2 text-[12px] font-semibold text-[#675788] hover:underline"
                          >
                            Open grid
                          </button>
                          <button
                            type="button"
                            onClick={() => scrollRail(railId, -1)}
                            aria-label={`Slide ${col.name} left`}
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#BCAAD8]/40 bg-white text-[#392B51] hover:bg-[#D9C5FF]"
                          >
                            <span className="material-symbols-outlined text-[18px]">
                              chevron_left
                            </span>
                          </button>
                          <button
                            type="button"
                            onClick={() => scrollRail(railId, 1)}
                            aria-label={`Slide ${col.name} right`}
                            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#BCAAD8]/40 bg-white text-[#392B51] hover:bg-[#D9C5FF]"
                          >
                            <span className="material-symbols-outlined text-[18px]">
                              chevron_right
                            </span>
                          </button>
                        </div>
                      </div>

                      <div
                        id={railId}
                        onDragOver={(e) => {
                          e.preventDefault();
                          setDropHoverTarget(col.id);
                        }}
                        onDragLeave={() => setDropHoverTarget(null)}
                        onDrop={(e) => {
                          e.preventDefault();
                          setDropHoverTarget(null);
                          if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                            handleRailFilesUpload(e.dataTransfer.files, col.id);
                          } else if (draggedFitId) {
                            handleMoveFitToTarget(draggedFitId, col.id);
                          }
                        }}
                        className={`rail-scroll flex min-h-[240px] flex-row gap-4 overflow-x-auto rounded-xl pb-2 transition-colors ${
                          dropHoverTarget === col.id
                            ? 'bg-[#D9C5FF]/25 ring-2 ring-dashed ring-[#675788]'
                            : ''
                        }`}
                      >
                        {colOutfits.length === 0 ? (
                          <div className="flex min-h-[220px] w-full flex-col items-center justify-center gap-1.5 rounded-xl border border-dashed border-[#BCAAD8] p-6 text-center text-[#675881]">
                            <span className="material-symbols-outlined text-[28px] text-[#675788]">
                              move_to_inbox
                            </span>
                            <p className="text-[13px] font-medium">
                              Drop a fit from Recents or drag a photo directly here
                            </p>
                          </div>
                        ) : (
                          colOutfits.map((fit) => renderFitCard(fit))
                        )}
                      </div>
                    </section>
                  );
                }))}
              </div>
            </div>
          </main>
        )}

        {view.kind === 'grid' && (
          <CollectionGridView
            collections={collections}
            outfits={outfits}
            initialCollectionId={view.collectionId}
            maxBudget={gridMaxBudget}
            onChangeMaxBudget={setGridMaxBudget}
            onBackToWorkspace={() => setView({ kind: 'workspace' })}
            onOpenOutfit={(outfitId) => setView({ kind: 'detail', outfitId })}
            onCollectionsChanged={loadWorkspaceData}
          />
        )}

        {view.kind === 'detail' && activeOutfit && (
          <OutfitEditorView
            outfit={activeOutfit}
            collections={collections}
            allOutfits={outfits}
            allUploads={uploads}
            wishlist={wishlist}
            onBack={() => setView({ kind: 'workspace' })}
            onOutfitChanged={(updated) => {
              setOutfits((prev) => prev.map((o) => (o.id === updated.id ? updated : o)));
              loadWorkspaceData();
            }}
            onOutfitDuplicated={(copy) => {
              setOutfits((prev) => [copy, ...prev]);
              setView({ kind: 'detail', outfitId: copy.id });
              loadWorkspaceData();
            }}
            onOutfitDeleted={(deletedId) => {
              setOutfits((prev) => prev.filter((o) => o.id !== deletedId));
              setView({ kind: 'workspace' });
              loadWorkspaceData();
            }}
            onWishlistChanged={loadWorkspaceData}
          />
        )}

        {view.kind === 'upload' && (
          <div className="flex flex-1 flex-col">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-6 py-4">
              <button
                type="button"
                onClick={() => setView({ kind: 'workspace' })}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-1.5 text-[13px] font-semibold text-[#392B51] hover:bg-[#D9C5FF]"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                Back to workspace
              </button>
              <span className="font-headline text-[24px] text-[#392B51]">
                Studio Upload &amp; Crop
              </span>
            </header>
            <div className="p-6">
              <DiscoverUploadView
                onOutfitCreated={async (created) => {
                  await loadWorkspaceData();
                  setView({ kind: 'detail', outfitId: created.id });
                }}
                onWishlistChanged={loadWorkspaceData}
              />
            </div>
          </div>
        )}

        {view.kind === 'wishlist' && (
          <div className="flex flex-1 flex-col">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-6 py-4">
              <button
                type="button"
                onClick={() => setView({ kind: 'workspace' })}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-1.5 text-[13px] font-semibold text-[#392B51] hover:bg-[#D9C5FF]"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                Back to workspace
              </button>
              <span className="font-headline text-[24px] text-[#392B51]">
                Wishlist &amp; Purchases
              </span>
            </header>
            <div className="p-6">
              <WishlistView
                items={wishlist}
                outfits={outfits}
                onRefresh={loadWorkspaceData}
                onOpenOutfit={(outfitId) => setView({ kind: 'detail', outfitId })}
              />
            </div>
          </div>
        )}

        {view.kind === 'settings' && (
          <div className="flex flex-1 flex-col">
            <header className="sticky top-0 z-10 flex items-center justify-between border-b border-[#BCAAD8]/40 bg-[#FEF7FF] px-6 py-4">
              <button
                type="button"
                onClick={() => setView({ kind: 'workspace' })}
                className="inline-flex items-center gap-1.5 rounded-full bg-[#F0E3FF] px-4 py-1.5 text-[13px] font-semibold text-[#392B51] hover:bg-[#D9C5FF]"
              >
                <span className="material-symbols-outlined text-[18px]">arrow_back</span>
                Back to workspace
              </button>
              <span className="font-headline text-[24px] text-[#392B51]">
                Account &amp; Privacy
              </span>
            </header>
            <div className="p-6">
              <SettingsView
                user={user}
                uploads={uploads}
                onUserUpdated={setUser}
                onRefreshUploads={loadWorkspaceData}
                onLoggedOut={handleLogout}
              />
            </div>
          </div>
        )}

        {/* Mobile Bottom Bar when AI panel is open (matches fitvault_workspace_mobile) */}
        {mobileAiOpen && (
          <div className="sticky bottom-0 z-30 flex justify-center border-t border-[#BCAAD8]/40 bg-[#FEF7FF] px-4 py-2.5 lg:hidden">
            <button
              type="button"
              onClick={() => setMobileAiOpen(false)}
              className="inline-flex w-full items-center justify-center gap-2 rounded-full bg-[#675788] px-5 py-2.5 text-[14px] font-semibold text-[#FDF7FF]"
            >
              <span className="material-symbols-outlined text-[18px]">view_agenda</span>
              <span>Back to FitVault Workspace</span>
            </button>
          </div>
        )}
      </div>

      {/* RIGHT SIDE WINDOW: Persistent Desktop Fit Bestie Sidebar */}
      <FitBestieSidebar
        variant="desktop"
        messages={chatMessages}
        onPushMessages={(msgs) => setChatMessages((prev) => [...prev, ...msgs])}
        activeMode={sidebarMode}
        activeOutfitId={activeOutfit?.id || null}
        activeOutfitName={activeOutfit?.name || null}
        activeCollectionId={view.kind === 'grid' && view.collectionId !== 'all' ? view.collectionId : null}
        recentUploads={uploads}
        onCommandApplied={handleAssistantResult}
      />
    </div>
  );
}

export default App;
