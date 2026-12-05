import React, { useEffect, useState } from 'react';
import { X, ChevronRight, ChevronLeft, ZoomIn, ZoomOut } from 'lucide-react';
import { MachinePhoto } from '../../types';
import { DriveImage } from '../common/DriveImage';

interface PhotoLightboxProps {
  photos: MachinePhoto[];
  initialIndex: number;
  onClose: () => void;
}

export const PhotoLightbox: React.FC<PhotoLightboxProps> = ({
  photos,
  initialIndex,
  onClose,
}) => {
  const [index, setIndex] = useState(initialIndex);
  const [zoomed, setZoomed] = useState(false);

  const current = photos[index];

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') setIndex((i) => (i - 1 + photos.length) % photos.length);
      if (e.key === 'ArrowLeft') setIndex((i) => (i + 1) % photos.length);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [photos.length, onClose]);

  if (!current) return null;

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/95 flex flex-col justify-between p-4 select-none"
      role="dialog"
      aria-modal="true"
    >
      <div className="flex items-center justify-between text-white">
        <div className="text-xs font-medium">
          <span>{current.name}</span>
          <span className="mx-2 text-slate-400">·</span>
          <span className="text-blue-300">
            {current.category === 'before'
              ? 'قبل از اورهال'
              : current.category === 'after'
              ? 'بعد از اورهال'
              : 'سایر تصاویر'}
          </span>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => setZoomed((z) => !z)}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
            title={zoomed ? 'کوچک‌نمایی' : 'بزرگ‌نمایی'}
          >
            {zoomed ? <ZoomOut className="w-4 h-4" /> : <ZoomIn className="w-4 h-4" />}
          </button>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-white/10 hover:bg-white/20"
            aria-label="بستن"
          >
            <X className="w-5 h-5" />
          </button>
        </div>
      </div>

      <div className="relative flex-1 flex items-center justify-center overflow-auto my-4">
        {photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((i) => (i - 1 + photos.length) % photos.length)}
            className="absolute right-2 z-10 p-3 rounded-full bg-white/15 hover:bg-white/25 text-white"
            aria-label="تصویر قبلی"
          >
            <ChevronRight className="w-6 h-6" />
          </button>
        )}

        <div
          className={`transition-transform duration-200 max-h-full max-w-full ${
            zoomed ? 'scale-150 cursor-zoom-out' : 'cursor-zoom-in'
          }`}
          onClick={() => setZoomed((z) => !z)}
        >
          <DriveImage
            src={current.url}
            thumbnailUrl={current.thumbnailUrl}
            driveFileId={current.driveFileId}
            alt={current.name}
            className="max-h-[76vh] max-w-[90vw] object-contain rounded-xl"
          />
        </div>

        {photos.length > 1 && (
          <button
            type="button"
            onClick={() => setIndex((i) => (i + 1) % photos.length)}
            className="absolute left-2 z-10 p-3 rounded-full bg-white/15 hover:bg-white/25 text-white"
            aria-label="تصویر بعدی"
          >
            <ChevronLeft className="w-6 h-6" />
          </button>
        )}
      </div>

      {photos.length > 1 && (
        <div className="flex flex-wrap items-center justify-center gap-2 max-h-24 overflow-y-auto pb-1">
          {photos.map((p, idx) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setIndex(idx)}
              className={`w-14 h-10 rounded-lg overflow-hidden border-2 shrink-0 ${
                idx === index ? 'border-[var(--rcg-accent)]' : 'border-transparent opacity-50'
              }`}
            >
              <DriveImage
                src={p.url}
                thumbnailUrl={p.thumbnailUrl}
                driveFileId={p.driveFileId}
                alt={p.name}
              />
            </button>
          ))}
        </div>
      )}
    </div>
  );
};
