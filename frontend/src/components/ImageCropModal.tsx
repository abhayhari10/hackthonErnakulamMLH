import React, { useRef, useState } from 'react';
import { Crop, X } from 'lucide-react';
import { authMediaUrl } from '../api';
import type { BoundingBox } from '../types';

interface ImageCropModalProps {
  imageUrl: string;
  initialBox?: BoundingBox | null;
  title?: string;
  onConfirm: (bbox: BoundingBox) => void;
  onClose: () => void;
}

export const ImageCropModal: React.FC<ImageCropModalProps> = ({
  imageUrl,
  initialBox,
  title = 'Select item region on photo',
  onConfirm,
  onClose,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<BoundingBox>(
    initialBox || { ymin: 180, xmin: 220, ymax: 620, xmax: 780 }
  );
  const [dragStart, setDragStart] = useState<{ x: number; y: number } | null>(null);

  const getRelativePoint = (clientX: number, clientY: number) => {
    const el = containerRef.current;
    if (!el) return { x: 0, y: 0 };
    const rect = el.getBoundingClientRect();
    const x = Math.max(0, Math.min(1000, Math.round(((clientX - rect.left) / rect.width) * 1000)));
    const y = Math.max(0, Math.min(1000, Math.round(((clientY - rect.top) / rect.height) * 1000)));
    return { x, y };
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    const pt = getRelativePoint(e.clientX, e.clientY);
    setDragStart(pt);
    setBox({ ymin: pt.y, xmin: pt.x, ymax: pt.y, xmax: pt.x });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStart) return;
    const pt = getRelativePoint(e.clientX, e.clientY);
    setBox({
      xmin: Math.min(dragStart.x, pt.x),
      ymin: Math.min(dragStart.y, pt.y),
      xmax: Math.max(dragStart.x, pt.x),
      ymax: Math.max(dragStart.y, pt.y),
    });
  };

  const handlePointerUp = () => {
    setDragStart(null);
  };

  const isValid = box.xmax - box.xmin >= 20 && box.ymax - box.ymin >= 20;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-[#1B1917]/55 p-4 backdrop-blur-[2px]">
      <div className="w-full max-w-xl rounded-2xl border border-[#BCAAD8]/50 bg-[#FEF7FF] shadow-2xl">
        <div className="flex items-center justify-between border-b border-[#BCAAD8]/40 bg-[#F9F0FF] px-5 py-4">
          <div className="flex items-center gap-2.5">
            <Crop className="h-4 w-4 text-[#675788]" />
            <h3 className="text-sm font-bold text-[#392B51]">{title}</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-full p-1.5 text-[#675881] hover:bg-[#EBDCFF] hover:text-[#392B51]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="p-5">
          <p className="mb-3 text-xs font-medium text-[#675881]">
            Click and drag across the outfit photo to highlight the clothing or accessory piece.
          </p>

          <div className="flex justify-center rounded-xl border border-[#BCAAD8]/40 bg-[#F5EAFF] p-3">
            <div
              ref={containerRef}
              onPointerDown={handlePointerDown}
              onPointerMove={handlePointerMove}
              onPointerUp={handlePointerUp}
              className="relative inline-block max-h-[55vh] cursor-crosshair select-none touch-none overflow-hidden rounded-lg"
            >
              <img
                src={authMediaUrl(imageUrl)}
                alt="Outfit reference for cropping"
                draggable={false}
                className="block max-h-[55vh] w-auto object-contain"
              />
              {/* Selection rectangle */}
              <div
                style={{
                  left: `${box.xmin / 10}%`,
                  top: `${box.ymin / 10}%`,
                  width: `${(box.xmax - box.xmin) / 10}%`,
                  height: `${(box.ymax - box.ymin) / 10}%`,
                }}
                className="pointer-events-none absolute border-2 border-[#675788] bg-[#675788]/15 shadow-[0_0_0_9999px_rgba(17,11,29,0.42)]"
              />
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-[#675881]">
              {isValid
                ? 'Region ready to crop'
                : 'Drag a slightly larger area over the item'}
            </span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                className="rounded-full bg-[#E9DEF8] px-4 py-2 text-xs font-semibold text-[#564E63] hover:bg-[#D9C5FF]"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!isValid}
                onClick={() => onConfirm(box)}
                className="rounded-full bg-[#675788] px-4 py-2 text-xs font-semibold text-[#FDF7FF] hover:opacity-90 disabled:opacity-45"
              >
                Apply crop
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
