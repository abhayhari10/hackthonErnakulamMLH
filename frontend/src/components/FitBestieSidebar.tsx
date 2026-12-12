import React, { useRef, useState } from 'react';
import { api, authMediaUrl } from '../api';
import type { AssistantCommandResponse, ChatMessage, UploadedImage } from '../types';

interface FitBestieSidebarProps {
  variant: 'desktop' | 'mobile';
  messages: ChatMessage[];
  onPushMessages: (msgs: ChatMessage[]) => void;
  activeMode: 'workspace' | 'grid' | 'detail' | 'other';
  activeOutfitId?: string | null;
  activeOutfitName?: string | null;
  activeCollectionId?: string | null;
  recentUploads: UploadedImage[];
  onCommandApplied: (res: AssistantCommandResponse) => Promise<void>;
  // Mobile controlled expansion
  mobileExpanded?: boolean;
  onMobileToggle?: (open: boolean) => void;
}

export const FitBestieSidebar: React.FC<FitBestieSidebarProps> = ({
  variant,
  messages,
  onPushMessages,
  activeMode,
  activeOutfitId,
  activeOutfitName,
  activeCollectionId,
  recentUploads,
  onCommandApplied,
  mobileExpanded = false,
  onMobileToggle,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [input, setInput] = useState('');
  const [sending, setSending] = useState(false);
  const [pendingAttachment, setPendingAttachment] = useState<{
    imageId: string;
    name: string;
    thumbUrl: string;
  } | null>(null);
  const [attachError, setAttachError] = useState<string | null>(null);

  const scrollToEnd = () => {
    setTimeout(() => {
      chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
    }, 50);
  };

  const handleFileAttach = async (file: File) => {
    setAttachError(null);
    try {
      const uploaded = await api.uploadQuick(file);
      setPendingAttachment({
        imageId: uploaded.id,
        name: uploaded.original_filename,
        thumbUrl: uploaded.image_url,
      });
    } catch (err) {
      setAttachError(err instanceof Error ? err.message : 'Could not attach image.');
    }
  };

  const runCommand = async (rawCmd: string) => {
    const cmd = rawCmd.trim();
    if (!cmd || sending) return;
    setSending(true);
    setAttachError(null);

    const attachmentSnapshot = pendingAttachment;
    const userMsg: ChatMessage = {
      id: `u-${Date.now()}`,
      sender: 'user',
      text: cmd,
      attachmentName: attachmentSnapshot?.name,
      attachmentThumbUrl: attachmentSnapshot?.thumbUrl,
    };
    onPushMessages([userMsg]);
    setInput('');
    setPendingAttachment(null);
    scrollToEnd();

    try {
      const res = await api.assistantCommand({
        command: cmd,
        image_id: attachmentSnapshot?.imageId || null,
        active_outfit_id: activeOutfitId || null,
        active_collection_id: activeCollectionId || null,
      });
      const botMsg: ChatMessage = {
        id: `a-${Date.now() + 1}`,
        sender: 'assistant',
        text: res.reply,
        tags: res.tags,
      };
      onPushMessages([botMsg]);
      await onCommandApplied(res);
      scrollToEnd();
    } catch (err) {
      const botErr: ChatMessage = {
        id: `e-${Date.now() + 1}`,
        sender: 'assistant',
        text: err instanceof Error ? err.message : 'Could not run that command right now.',
      };
      onPushMessages([botErr]);
      scrollToEnd();
    } finally {
      setSending(false);
    }
  };

  const quickChips =
    activeMode === 'detail'
      ? [
          {
            label: 'Pick all lowest (Green)',
            cmd: 'Select lowest price on all pieces',
          },
        ]
      : activeMode === 'grid'
      ? [
          { label: 'Under ₹2,200', cmd: 'Show fits under 2200' },
          { label: 'Show all fits', cmd: 'Reset all filters' },
        ]
      : [
          {
            label: '+ New "Winter"',
            cmd: 'Create collection Winter',
          },
          {
            label: '+ New "Main Character Fits"',
            cmd: 'Create collection Main Character Fits',
          },
        ];

  const subtitle =
    activeMode === 'detail'
      ? `Customizing ${activeOutfitName || 'fit'}`
      : activeMode === 'grid'
      ? 'Filter, rename, or sort by vibe'
      : 'Drop a fit pic & tell me the vibe';

  const panelBody = (
    <>
      {/* Conversation Thread */}
      <div className="flex flex-1 flex-col gap-4 overflow-y-auto px-5 py-4 min-h-[240px] max-h-[380px] lg:max-h-none">
        {messages.map((m) =>
          m.sender === 'user' ? (
            <div key={m.id} className="flex flex-col items-end gap-1">
              <span className="text-[12px] font-semibold text-[#675881]">You</span>
              <div className="flex max-w-[90%] flex-col gap-2 rounded-2xl bg-[#675788] p-3.5 text-[#FDF7FF]">
                {m.attachmentThumbUrl && (
                  <div className="flex items-center gap-2 rounded-xl bg-white p-1.5 text-[#392B51]">
                    <img
                      src={authMediaUrl(m.attachmentThumbUrl)}
                      alt={m.attachmentName || 'Fit pic'}
                      className="h-12 w-10 shrink-0 rounded-md object-cover"
                    />
                    <span className="font-mono truncate text-[12px] font-semibold">
                      {m.attachmentName}
                    </span>
                  </div>
                )}
                <p className="text-[13px] font-medium leading-relaxed">{m.text}</p>
              </div>
            </div>
          ) : (
            <div key={m.id} className="flex flex-col gap-1">
              <span className="text-[12px] font-semibold text-[#675788]">Nila</span>
              <div className="flex flex-col gap-2 rounded-2xl border border-[#BCAAD8]/35 bg-white p-3.5">
                <p className="text-[14px] font-medium leading-relaxed text-[#392B51]">{m.text}</p>
                {m.tags && m.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {m.tags.map((t, i) => (
                      <span
                        key={i}
                        className={`font-mono rounded-full px-2.5 py-0.5 text-[11px] font-semibold ${
                          i === 0 && t.includes('₹')
                            ? 'bg-[#95F8A7] text-[#00210A]'
                            : 'bg-[#E9DEF8] text-[#564E63]'
                        }`}
                      >
                        {t}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )
        )}
        <div ref={chatEndRef} />
      </div>

      {/* Quick Attach from Recent Uploads */}
      {recentUploads.length > 0 && (
        <div className="flex items-center justify-between gap-2 border-t border-[#BCAAD8]/30 bg-[#F9F0FF] px-5 py-2">
          <span className="shrink-0 text-[12px] font-semibold text-[#675881]">Quick attach:</span>
          <div className="flex items-center gap-1.5 overflow-x-auto">
            {recentUploads.slice(0, 3).map((u) => (
              <button
                key={u.id}
                type="button"
                onClick={() =>
                  setPendingAttachment({
                    imageId: u.id,
                    name: u.original_filename,
                    thumbUrl: u.image_url,
                  })
                }
                className="flex shrink-0 items-center gap-1.5 rounded-full border border-[#BCAAD8]/50 bg-white px-2.5 py-1 text-[11px] font-semibold text-[#392B51] transition-colors duration-300 hover:border-[#675788]"
              >
                <img
                  src={authMediaUrl(u.image_url)}
                  alt=""
                  className="h-4 w-4 rounded-full object-cover"
                />
                <span className="max-w-[70px] truncate">{u.original_filename}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Quick Command Chips */}
      <div className="flex flex-wrap gap-1.5 border-t border-[#BCAAD8]/30 bg-[#F9F0FF] px-5 py-2.5">
        {quickChips.map((c) => (
          <button
            key={c.cmd}
            type="button"
            disabled={sending}
            onClick={() => runCommand(c.cmd)}
            className="rounded-full border border-[#BCAAD8]/50 bg-white px-3 py-1 text-[12px] font-semibold text-[#392B51] transition-colors duration-300 hover:border-[#675788] hover:bg-[#D9C5FF]/40"
          >
            {c.label}
          </button>
        ))}
      </div>

      {/* Composer */}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          runCommand(input);
        }}
        className="flex flex-col gap-2 border-t border-[#BCAAD8]/40 bg-white p-4"
      >
        {attachError && <p className="text-[11px] font-medium text-[#A8364B]">{attachError}</p>}

        {pendingAttachment && (
          <div className="flex items-center justify-between gap-2 rounded-xl border border-[#675788]/40 bg-[#F9F0FF] p-2">
            <div className="flex min-w-0 items-center gap-2">
              <img
                src={authMediaUrl(pendingAttachment.thumbUrl)}
                alt="Attached fit"
                className="h-12 w-10 shrink-0 rounded-md object-cover"
              />
              <div className="min-w-0">
                <p className="truncate text-[12px] font-semibold text-[#392B51]">
                  {pendingAttachment.name}
                </p>
                <p className="font-mono text-[11px] font-semibold text-[#675788]">
                  Ready to file
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setPendingAttachment(null)}
              aria-label="Remove attached picture"
              className="flex h-7 w-7 items-center justify-center rounded-full bg-[#F0E3FF] text-[#392B51] hover:bg-[#F97386]/30"
            >
              <span className="material-symbols-outlined text-[16px]">close</span>
            </button>
          </div>
        )}

        <div className="flex items-end gap-2">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            className="sr-only"
            onChange={(e) => {
              const f = e.target.files?.[0];
              if (f) handleFileAttach(f);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            title="Attach fit picture"
            aria-label="Attach fit picture"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#E9DEF8] text-[#564E63] transition-colors duration-300 hover:bg-[#D9C5FF] hover:text-[#4D3D6D]"
          >
            <span className="material-symbols-outlined text-[20px]">add_photo_alternate</span>
          </button>

          <textarea
            rows={2}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.shiftKey) {
                e.preventDefault();
                runCommand(input);
              }
            }}
            placeholder={
              activeMode === 'detail'
                ? 'e.g. Select lowest price on all pieces...'
                : "e.g. Add this to 'Winter' and name it Trench Fit..."
            }
            className="flex-1 resize-none rounded-xl border border-[#BCAAD8] bg-[#F9F0FF] px-3.5 py-2 text-[13px] font-medium text-[#392B51] placeholder:text-[#675881]/70 focus:border-[#675788] focus:outline-none focus:ring-1 focus:ring-[#675788]"
          />

          <button
            type="submit"
            disabled={sending || !input.trim()}
            aria-label="Send command"
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#675788] text-[#FDF7FF] transition-transform duration-300 hover:opacity-90 active:scale-95 disabled:opacity-45"
          >
            <span className="material-symbols-outlined text-[20px]">
              {sending ? 'hourglass_top' : 'arrow_upward'}
            </span>
          </button>
        </div>
      </form>
    </>
  );

  if (variant === 'mobile') {
    if (!mobileExpanded) return null;
    return (
      <section
        aria-label="Nila Mobile Panel"
        className="animate-fade-rise flex flex-col border-b border-[#BCAAD8]/50 bg-[#F5EAFF] lg:hidden"
      >
        <div className="flex items-center justify-between border-b border-[#BCAAD8]/35 bg-[#F9F0FF] px-4 py-3">
          <div className="flex items-center gap-2">
            <span
              className="material-symbols-outlined text-[18px] text-[#675788]"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              auto_awesome
            </span>
            <h2 className="text-[15px] font-bold text-[#392B51]">Nila</h2>
          </div>
          <button
            type="button"
            onClick={() => onMobileToggle?.(false)}
            aria-label="Collapse assistant"
            className="flex h-8 w-8 items-center justify-center rounded-full border border-[#BCAAD8]/40 bg-white text-[#392B51]"
          >
            <span className="material-symbols-outlined text-[18px]">keyboard_arrow_up</span>
          </button>
        </div>
        {panelBody}
      </section>
    );
  }

  return (
    <aside
      aria-label="Nila Command Side Window"
      className="hidden w-[390px] shrink-0 flex-col border-l border-[#BCAAD8]/40 bg-[#F5EAFF] lg:sticky lg:top-0 lg:flex lg:h-screen"
    >
      <header className="flex items-center justify-between gap-2 border-b border-[#BCAAD8]/40 bg-[#F9F0FF] px-5 py-4">
        <div className="flex items-center gap-2.5">
          <div className="flex h-8 w-8 items-center justify-center rounded-full bg-[#D9C5FF] text-[#4D3D6D]">
            <span
              className="material-symbols-outlined text-[18px]"
              style={{ fontVariationSettings: "'FILL' 1" }}
            >
              auto_awesome
            </span>
          </div>
          <div>
            <h2 className="text-[16px] font-bold leading-tight text-[#392B51]">Nila</h2>
            <p className="text-[12px] font-semibold text-[#675881]">{subtitle}</p>
          </div>
        </div>
        <span className="font-mono rounded-full bg-[#D9C5FF] px-2.5 py-1 text-[11px] font-semibold text-[#4D3D6D]">
          Live
        </span>
      </header>
      {panelBody}
    </aside>
  );
};
