import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Grid2x2,
  Columns2,
  Columns3,
  Table2,
  Plus,
  Share2,
  Eye,
  Trash2,
  Copy,
  QrCode,
  ChevronRight,
  ChevronLeft,
  FolderOpen,
  Pause,
  Play,
  Send,
  FileDown,
  X,
  MoreVertical,
  Zap,
  Maximize2,
  Globe,
} from 'lucide-react';
import { useAppStore } from '../store/useAppStore';
import {
  AppSettings,
  CardDisplayConfig,
  Machine,
  StatusDefinition,
} from '../types';
import { DEFAULT_CARD_DISPLAY_CONFIG } from '../utils/defaults';
import { formatDate, formatPrice, toPersianDigits } from '../utils/jalali';
import { DriveImage } from '../components/common/DriveImage';
import { SoldInfoModal } from '../components/common/SoldInfoModal';
import { exportMachinesToSpreadsheet } from '../services/excelService';

type CatalogCardDensity = 'cols-2' | 'cols-3' | 'cols-4';

interface MachineGridCardProps {
  machine: Machine;
  statuses: StatusDefinition[];
  settings: AppSettings;
  cardConfig: CardDisplayConfig;
  isSelected: boolean;
  canEdit: boolean;
  cardDensity: CatalogCardDensity;
  onToggleSelect: (id: string) => void;
  onOpenProfile: (id: string) => void;
  onOpenDriveGallery: (id: string) => void;
  onStatusChange: (m: Machine, statusId: string) => void;
  onOpenQr: (id: string) => void;
  onOpenShare: (id: string) => void;
  onSendBale: (id: string) => void;
  onDuplicate: (id: string) => void;
  onSoftDelete: (m: Machine) => void;
}

const MachineGridCard: React.FC<MachineGridCardProps> = ({
  machine: m,
  statuses,
  settings,
  cardConfig,
  isSelected,
  canEdit,
  cardDensity,
  onToggleSelect,
  onOpenProfile,
  onOpenDriveGallery,
  onStatusChange,
  onOpenQr,
  onOpenShare,
  onSendBale,
  onDuplicate,
  onSoftDelete,
}) => {
  const [previewIdx, setPreviewIdx] = useState(0);
  const [isHovered, setIsHovered] = useState(false);
  const [cardMenuOpen, setCardMenuOpen] = useState(false);
  const cardMenuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!cardMenuOpen) return;
    const onOutside = (e: MouseEvent) => {
      if (cardMenuRef.current && !cardMenuRef.current.contains(e.target as Node)) {
        setCardMenuOpen(false);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setCardMenuOpen(false);
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [cardMenuOpen]);

  const previewPhotos = useMemo(() => {
    const selected = (m.previewPhotoIds || [])
      .map((id) => m.photos.find((p) => p.id === id))
      .filter((p): p is NonNullable<typeof p> => Boolean(p));
    if (selected.length > 0) return selected;
    const cover = m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0];
    return cover ? [cover] : [];
  }, [m.previewPhotoIds, m.coverPhotoId, m.photos]);

  useEffect(() => {
    setPreviewIdx(0);
  }, [m.id, previewPhotos.length]);

  useEffect(() => {
    if (!cardConfig.autoPlaySlideshow || previewPhotos.length <= 1 || isHovered) return;
    if (typeof window !== 'undefined' && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return;
    }
    const intervalMs = Math.max(1500, (cardConfig.slideshowIntervalSec || 3) * 1000);
    const timer = window.setInterval(() => {
      setPreviewIdx((prev) => (prev + 1) % previewPhotos.length);
    }, intervalMs);
    return () => window.clearInterval(timer);
  }, [cardConfig.autoPlaySlideshow, cardConfig.slideshowIntervalSec, previewPhotos.length, isHovered]);

  const safeIdx = previewIdx < previewPhotos.length ? previewIdx : 0;
  const st = statuses.find((s) => s.id === m.statusId);
  const isPhotoFirst = cardDensity === 'cols-4';

  const subtitleParts: string[] = [];
  if (cardConfig.showBrand && m.brand) subtitleParts.push(m.brand);
  if (m.machineType) subtitleParts.push(m.machineType);
  if (cardDensity === 'cols-2' && cardConfig.showYear && m.specs.year) {
    subtitleParts.push(`سال ${toPersianDigits(String(m.specs.year))}`);
  }

  const metricItems: Array<{ key: string; icon: React.ReactNode; value: string; label: string }> = [];
  if (cardDensity === 'cols-2') {
    if (cardConfig.showWorkingDimensions && m.specs.workingDimensions) {
      metricItems.push({
        key: 'dims',
        icon: <Maximize2 className="w-3 h-3 text-slate-400 shrink-0" />,
        value: String(m.specs.workingDimensions),
        label: 'ابعاد کاری',
      });
    }
    if (cardConfig.showMotorPower && m.specs.motorPower) {
      metricItems.push({
        key: 'power',
        icon: <Zap className="w-3 h-3 text-slate-400 shrink-0" />,
        value: String(m.specs.motorPower),
        label: 'قدرت موتور',
      });
    }
    if (cardConfig.showOriginCountry && m.specs.originCountry) {
      metricItems.push({
        key: 'origin',
        icon: <Globe className="w-3 h-3 text-slate-400 shrink-0" />,
        value: String(m.specs.originCountry),
        label: 'کشور سازنده',
      });
    }
  }

  const mediaFrameClass =
    cardDensity === 'cols-4'
      ? 'h-16 sm:h-24 md:h-28'
      : cardDensity === 'cols-3'
      ? 'h-24 sm:h-32 md:h-36'
      : 'h-32 sm:h-44 md:h-52';

  const renderCardDropdownMenu = () => (
    <div className="relative" ref={cardMenuRef}>
      <button
        type="button"
        onClick={() => setCardMenuOpen((v) => !v)}
        aria-expanded={cardMenuOpen}
        aria-haspopup="menu"
        aria-label="اقدامات بیشتر"
        className={`p-1 rounded-lg border border-transparent transition-colors ${
          cardMenuOpen
            ? 'bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white border-slate-200 dark:border-slate-700'
            : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800'
        }`}
      >
        <MoreVertical className="w-3.5 h-3.5" />
      </button>

      {cardMenuOpen && (
        <div
          role="menu"
          className="absolute left-0 bottom-full mb-1.5 w-48 max-w-[calc(100vw-2rem)] rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-40 text-xs"
        >
          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCardMenuOpen(false);
              onOpenProfile(m.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
          >
            <Eye className="w-3.5 h-3.5 text-[var(--rcg-accent)] shrink-0" />
            <span>مشاهده پروفایل کامل</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCardMenuOpen(false);
              onSendBale(m.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 font-medium"
          >
            <Send className="w-3.5 h-3.5 shrink-0" />
            <span>ارسال سریع در بله</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCardMenuOpen(false);
              onOpenShare(m.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
          >
            <Share2 className="w-3.5 h-3.5 text-[var(--rcg-accent)] shrink-0" />
            <span>اشتراک‌گذاری و کاتالوگ</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCardMenuOpen(false);
              onOpenQr(m.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
          >
            <QrCode className="w-3.5 h-3.5 shrink-0" />
            <span>برچسب و کد QR</span>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setCardMenuOpen(false);
              onOpenDriveGallery(m.id);
            }}
            className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
          >
            <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
            <span>گالری پوشه درایو</span>
          </button>

          {canEdit && (
            <>
              <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCardMenuOpen(false);
                  onDuplicate(m.id);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>ایجاد رونوشت (کپی)</span>
              </button>
              <button
                type="button"
                role="menuitem"
                onClick={() => {
                  setCardMenuOpen(false);
                  onSoftDelete(m);
                }}
                className="w-full flex items-center gap-2 px-2.5 py-2 rounded-xl text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium"
              >
                <Trash2 className="w-3.5 h-3.5 shrink-0" />
                <span>انتقال به سطل بازیافت</span>
              </button>
            </>
          )}
        </div>
      )}
    </div>
  );

  return (
    <div
      className={`group/card rounded-2xl bg-white dark:bg-slate-900 border transition-all duration-200 flex flex-col min-w-0 hover:shadow-md hover:-translate-y-0.5 ${
        isPhotoFirst
          ? 'p-1 sm:p-1.5'
          : cardDensity === 'cols-3'
          ? 'p-1.5 sm:p-2'
          : 'p-2 sm:p-2.5'
      } ${
        isSelected
          ? 'border-[var(--rcg-accent)] ring-2 ring-[var(--rcg-accent)]/20'
          : 'border-slate-200/90 dark:border-slate-800'
      }`}
    >
      {/* Inset Rounded Media Frame */}
      <div
        className={`group relative ${mediaFrameClass} bg-slate-100 dark:bg-slate-800 cursor-pointer overflow-hidden rounded-xl`}
        onClick={() => onOpenProfile(m.id)}
        onMouseEnter={() => setIsHovered(true)}
        onMouseLeave={() => setIsHovered(false)}
      >
        {previewPhotos.length === 0 ? (
          <DriveImage
            src={undefined}
            alt={m.model}
            className="w-full h-full object-cover"
          />
        ) : (
          previewPhotos.map((ph, idx) => {
            const isActive = idx === safeIdx;
            return (
              <div
                key={ph.id}
                className={`absolute inset-0 transition-all duration-700 ease-in-out ${
                  isActive
                    ? 'opacity-100 scale-100 z-0'
                    : 'opacity-0 scale-[1.04] pointer-events-none'
                }`}
              >
                <DriveImage
                  src={ph.url}
                  thumbnailUrl={ph.thumbnailUrl}
                  driveFileId={ph.driveFileId}
                  alt={ph.name || m.model}
                  className="w-full h-full object-cover"
                />
              </div>
            );
          })
        )}

        <div className="absolute inset-x-0 bottom-0 h-12 bg-gradient-to-t from-black/65 via-black/15 to-transparent pointer-events-none z-10" />

        {/* Top-right selection checkbox + compact status tag */}
        <div
          className={`absolute z-20 flex items-center gap-1 ${
            isPhotoFirst ? 'top-1 right-1 sm:top-1.5 sm:right-1.5' : 'top-1.5 right-1.5'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          <label
            className={`inline-flex items-center justify-center rounded-lg bg-black/45 backdrop-blur-sm hover:bg-black/65 transition-colors cursor-pointer ${
              isPhotoFirst ? 'w-4 h-4 sm:w-5 sm:h-5' : 'w-5 h-5 sm:w-6 sm:h-6'
            }`}
          >
            <input
              type="checkbox"
              checked={isSelected}
              onChange={() => onToggleSelect(m.id)}
              className={`rounded border-white/80 accent-[var(--rcg-accent)] cursor-pointer ${
                isPhotoFirst ? 'w-2.5 h-2.5 sm:w-3 sm:h-3' : 'w-3 h-3'
              }`}
              aria-label={`انتخاب ${m.model}`}
            />
          </label>
          {cardConfig.showStatus && st && (
            <span
              className={`${
                isPhotoFirst
                  ? 'hidden sm:inline-flex max-w-[74px]'
                  : cardDensity === 'cols-3'
                  ? 'hidden sm:inline-flex max-w-[82px]'
                  : 'inline-flex max-w-[96px]'
              } items-center gap-1 rounded-lg bg-white/95 dark:bg-slate-900/90 backdrop-blur-sm px-1.5 py-0.5 text-[9.5px] sm:text-[10px] font-bold text-slate-800 dark:text-slate-100 shadow-sm truncate`}
            >
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: st.color }}
              />
              <span className="truncate">{st.label}</span>
            </span>
          )}
        </div>

        {/* Top-left quick Drive folder + slide counter */}
        <div
          className={`absolute z-20 flex items-center gap-1 ${
            isPhotoFirst ? 'top-1 left-1 sm:top-1.5 sm:left-1.5' : 'top-1.5 left-1.5'
          }`}
          onClick={(e) => e.stopPropagation()}
        >
          {m.photoDirectoryPath && (
            <button
              type="button"
              onClick={() => onOpenDriveGallery(m.id)}
              className={`${
                isPhotoFirst ? 'hidden sm:flex w-5 h-5' : 'flex w-5 h-5 sm:w-6 sm:h-6'
              } rounded-lg bg-black/45 hover:bg-black/70 backdrop-blur-sm text-amber-300 items-center justify-center transition-colors`}
              title={`پوشه متصل: ${m.photoDirectoryPath}`}
            >
              <FolderOpen className="w-3 h-3" />
            </button>
          )}
          {previewPhotos.length > 1 && (
            <div
              className={`${
                isPhotoFirst ? 'hidden sm:inline-flex' : 'inline-flex'
              } items-center gap-1 rounded-lg bg-black/55 backdrop-blur-sm text-white text-[9.5px] font-bold px-1.5 py-0.5 font-mono-num`}
            >
              {cardConfig.autoPlaySlideshow ? (
                isHovered ? <Pause className="w-2.5 h-2.5" /> : <Play className="w-2.5 h-2.5" />
              ) : null}
              <span>
                {toPersianDigits(safeIdx + 1)}/{toPersianDigits(previewPhotos.length)}
              </span>
            </div>
          )}
        </div>

        {previewPhotos.length > 1 && (
          <>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPreviewIdx((i) => (i - 1 + previewPhotos.length) % previewPhotos.length);
              }}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 z-20 p-1 rounded-full bg-black/55 hover:bg-black/80 text-white opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="عکس پیش‌نمایش قبلی"
            >
              <ChevronRight className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setPreviewIdx((i) => (i + 1) % previewPhotos.length);
              }}
              className="absolute left-1.5 top-1/2 -translate-y-1/2 z-20 p-1 rounded-full bg-black/55 hover:bg-black/80 text-white opacity-0 group-hover:opacity-100 transition-opacity"
              aria-label="عکس پیش‌نمایش بعدی"
            >
              <ChevronLeft className="w-3.5 h-3.5" />
            </button>

            <div
              className="absolute bottom-2 inset-x-0 z-20 flex items-center justify-center gap-1 pointer-events-auto"
              onClick={(e) => e.stopPropagation()}
            >
              {previewPhotos.slice(0, 6).map((ph, idx) => (
                <button
                  key={ph.id}
                  type="button"
                  onClick={() => setPreviewIdx(idx)}
                  aria-label={`تصویر ${idx + 1}`}
                  className={`h-1 rounded-full transition-all duration-300 ${
                    idx === safeIdx ? 'w-3.5 bg-white' : 'w-1 bg-white/45 hover:bg-white/80'
                  }`}
                />
              ))}
            </div>
          </>
        )}
      </div>

      {/* Card Body: Photo-First Minimal Footer for 4-col, Compact Body for 3-col, Full Card Body for 2-col */}
      {isPhotoFirst ? (
        <div className="px-0.5 sm:px-1 pt-1 sm:pt-1.5 pb-0.5 flex flex-col gap-0.5 min-w-0">
          <div className="flex items-center justify-between gap-0.5 sm:gap-1 min-w-0">
            {cardConfig.showNameAndModel ? (
              <button
                type="button"
                onClick={() => onOpenProfile(m.id)}
                className="text-right font-bold sm:font-extrabold text-[10px] sm:text-[11.5px] text-slate-900 dark:text-white hover:text-[var(--rcg-accent)] transition-colors truncate min-w-0 flex-1"
                title={m.model}
              >
                {m.model}
              </button>
            ) : (
              <span className="flex-1" />
            )}
            {renderCardDropdownMenu()}
          </div>

          <div className="flex items-center justify-between gap-1 min-w-0">
            {cardConfig.showSalePrice ? (
              <span className="text-[9.5px] sm:text-[10.5px] font-extrabold font-mono-num text-[var(--rcg-accent)] truncate">
                {formatPrice(Number(m.specs.salePrice), settings.currency)}
              </span>
            ) : (
              <span className="text-[9.5px] sm:text-[10.5px] text-slate-400 truncate">{m.brand}</span>
            )}
            <button
              type="button"
              onClick={() => onSendBale(m.id)}
              className="hidden sm:flex w-6 h-6 rounded-lg bg-emerald-50 dark:bg-emerald-950/40 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 items-center justify-center shrink-0 transition-colors"
              title="ارسال سریع در بله"
              aria-label="ارسال در بله"
            >
              <Send className="w-3 h-3" />
            </button>
          </div>
        </div>
      ) : (
        <div className={`px-0.5 sm:px-1 ${cardDensity === 'cols-3' ? 'pt-1.5' : 'pt-2'} pb-0.5 flex-1 flex flex-col min-w-0`}>
          {(cardConfig.showNameAndModel || cardConfig.showSalePrice) && (
            <div
              className={`flex ${
                cardDensity === 'cols-3'
                  ? 'flex-col sm:flex-row sm:items-baseline sm:justify-between gap-0.5 sm:gap-1.5'
                  : 'items-baseline justify-between gap-1.5'
              } min-w-0`}
            >
              {cardConfig.showNameAndModel ? (
                <button
                  type="button"
                  onClick={() => onOpenProfile(m.id)}
                  className={`text-right font-extrabold ${
                    cardDensity === 'cols-2'
                      ? 'text-xs sm:text-sm'
                      : 'text-[11px] sm:text-xs'
                  } text-slate-900 dark:text-white hover:text-[var(--rcg-accent)] transition-colors line-clamp-1 min-w-0`}
                  title={m.model}
                >
                  {m.model}
                </button>
              ) : (
                <span />
              )}

              {cardConfig.showSalePrice && (
                <span
                  className={`shrink-0 font-extrabold font-mono-num text-[var(--rcg-accent)] truncate ${
                    cardDensity === 'cols-2' ? 'text-[11px] sm:text-[13px]' : 'text-[10px] sm:text-[11.5px]'
                  }`}
                >
                  {formatPrice(Number(m.specs.salePrice), settings.currency)}
                </span>
              )}
            </div>
          )}

          {subtitleParts.length > 0 && (
            <div
              className={`mt-0.5 flex items-center gap-1 ${
                cardDensity === 'cols-2' ? 'text-[10.5px] sm:text-xs' : 'text-[9.5px] sm:text-[11px]'
              } text-slate-500 dark:text-slate-400 truncate`}
            >
              {subtitleParts.map((part, idx) => (
                <React.Fragment key={idx}>
                  {idx > 0 && <span aria-hidden="true">·</span>}
                  <span className={part.startsWith('سال') ? 'font-mono-num shrink-0' : 'truncate'}>
                    {part}
                  </span>
                </React.Fragment>
              ))}
            </div>
          )}

          {cardDensity === 'cols-2' && metricItems.length > 0 && (
            <div className="hidden sm:flex mt-1.5 pt-1.5 border-t border-slate-100 dark:border-slate-800 items-center flex-wrap gap-x-2.5 gap-y-1 text-[10.5px] text-slate-600 dark:text-slate-300">
              {metricItems.slice(0, 2).map((item) => (
                <div key={item.key} className="inline-flex items-center gap-1 min-w-0" title={item.label}>
                  {item.icon}
                  <span className="font-semibold font-mono-num truncate max-w-[95px]">{item.value}</span>
                </div>
              ))}
            </div>
          )}

          <div className="mt-auto pt-1.5">
            <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1 min-w-0">
              {cardConfig.showStatus ? (
                <select
                  disabled={!canEdit}
                  value={m.statusId}
                  onChange={(e) => onStatusChange(m, e.target.value)}
                  style={{ color: st?.color }}
                  className={`min-w-0 flex-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-1 sm:px-1.5 py-0.5 font-bold focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)] ${
                    cardDensity === 'cols-2'
                      ? 'text-[10px] sm:text-[11px] max-w-[95px] sm:max-w-[120px]'
                      : 'text-[9.5px] sm:text-[10.5px] max-w-[58px] sm:max-w-[96px]'
                  }`}
                  aria-label={`تغییر وضعیت ${m.model}`}
                >
                  {statuses.map((s) => (
                    <option key={s.id} value={s.id} className="text-slate-900 dark:text-slate-100">
                      {s.label}
                    </option>
                  ))}
                </select>
              ) : (
                <span />
              )}

              <div className="flex items-center gap-0.5 sm:gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onSendBale(m.id)}
                  className={`inline-flex items-center gap-1 p-1 sm:px-2 sm:py-1 rounded-lg text-[10.5px] font-bold text-emerald-700 dark:text-emerald-400 bg-emerald-50/90 dark:bg-emerald-950/40 hover:bg-emerald-100 dark:hover:bg-emerald-900/50 whitespace-nowrap transition-colors ${
                    cardDensity === 'cols-3' ? 'hidden sm:inline-flex' : ''
                  }`}
                  title="ارسال آلبوم و مشخصات در بله"
                  aria-label="ارسال در بله"
                >
                  <Send className="w-3 h-3 shrink-0" />
                  {cardDensity === 'cols-2' && <span className="hidden sm:inline">بله</span>}
                </button>

                <button
                  type="button"
                  onClick={() => onOpenProfile(m.id)}
                  className="inline-flex items-center gap-1 p-1 sm:px-2 sm:py-1 rounded-lg text-[10.5px] font-bold bg-slate-900 hover:bg-slate-800 dark:bg-[var(--rcg-accent)] dark:hover:bg-[var(--rcg-accent-hover)] text-white whitespace-nowrap transition-colors"
                  title="مشاهده پروفایل دستگاه"
                  aria-label="مشاهده پروفایل"
                >
                  <Eye className="w-3 h-3 shrink-0" />
                  {cardDensity === 'cols-2' && <span className="hidden sm:inline">پروفایل</span>}
                </button>

                {renderCardDropdownMenu()}
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const MachinesListPage: React.FC = () => {
  const {
    machines,
    customers,
    fields,
    statuses,
    settings,
    globalSearch,
    setGlobalSearch,
    setActivePage,
    openMachineForm,
    setShareWizardMachineId,
    setQrLabelMachineId,
    openBaleQuickSend,
    changeMachineStatus,
    duplicateMachine,
    softDeleteMachine,
    openConfirm,
  } = useAppStore();

  const [layoutMode, setLayoutMode] = useState<'cols-2' | 'cols-3' | 'cols-4' | 'table'>(
    settings.layoutStyle === 'compact-table' ? 'table' : 'cols-3'
  );
  const [selectedIds, setSelectedIds] = useState<string[]>([]);
  const [soldTargetMachine, setSoldTargetMachine] = useState<Machine | null>(null);
  const [openRowMenuId, setOpenRowMenuId] = useState<string | null>(null);

  useEffect(() => {
    if (!openRowMenuId) return;
    const onOutside = (e: MouseEvent) => {
      const target = e.target as HTMLElement;
      if (!target.closest('[data-row-action-menu="true"]')) {
        setOpenRowMenuId(null);
      }
    };
    const onEsc = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenRowMenuId(null);
      }
    };
    document.addEventListener('mousedown', onOutside);
    window.addEventListener('keydown', onEsc);
    return () => {
      document.removeEventListener('mousedown', onOutside);
      window.removeEventListener('keydown', onEsc);
    };
  }, [openRowMenuId]);

  const canEdit = settings.userRole !== 'viewer';
  const activeMachines = useMemo(() => machines.filter((m) => !m.isDeleted), [machines]);

  const cardConfig: CardDisplayConfig = useMemo(
    () => ({
      ...DEFAULT_CARD_DISPLAY_CONFIG,
      ...(settings.cardDisplayConfig || {}),
    }),
    [settings.cardDisplayConfig]
  );

  const customerMap = useMemo(() => {
    const map = new Map<string, string>();
    activeMachines.forEach((m) => {
      if (m.soldInfo?.buyer?.trim()) {
        map.set(m.id, m.soldInfo.buyer.trim());
        return;
      }
      const linked = customers.filter((c) => c.interestedMachineIds.includes(m.id));
      if (linked.length > 0) {
        map.set(
          m.id,
          linked.map((c) => (c.company ? `${c.name} (${c.company})` : c.name)).join('، ')
        );
        return;
      }
      const specCustomer = m.specs.customerName;
      if (typeof specCustomer === 'string' && specCustomer.trim()) {
        map.set(m.id, specCustomer.trim());
      }
    });
    return map;
  }, [activeMachines, customers]);

  const filteredMachines = useMemo(() => {
    const q = globalSearch.trim().toLowerCase();

    const list = activeMachines.filter((m) => {
      if (!q) return true;
      const customerText = customerMap.get(m.id) || '';
      const haystack = [
        m.model,
        m.brand,
        m.machineType,
        m.notes,
        customerText,
        ...Object.values(m.specs).map((v) => String(v)),
      ]
        .join(' ')
        .toLowerCase();
      return haystack.includes(q);
    });

    return [...list].sort(
      (a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime()
    );
  }, [activeMachines, customerMap, globalSearch]);

  const handleStatusSelect = (machine: Machine, nextStatusId: string) => {
    if (nextStatusId === 'sold') {
      setSoldTargetMachine(machine);
    } else {
      changeMachineStatus(machine.id, nextStatusId);
    }
  };

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  };

  const handleBulkDelete = () => {
    if (selectedIds.length === 0) return;
    openConfirm({
      title: `حذف ${toPersianDigits(selectedIds.length)} دستگاه انتخاب‌شده`,
      message: 'دستگاه‌های انتخاب‌شده به سطل بازیافت منتقل می‌شوند و امکان بازیابی آن‌ها وجود دارد.',
      confirmLabel: 'انتقال به بازیافت',
      tone: 'danger',
      onConfirm: async () => {
        for (const id of selectedIds) {
          await softDeleteMachine(id);
        }
        setSelectedIds([]);
      },
    });
  };

  const requestSoftDelete = (machine: Machine) => {
    openConfirm({
      title: 'انتقال به سطل بازیافت',
      message: `آیا دستگاه «${machine.model}» به سطل بازیافت منتقل شود؟`,
      confirmLabel: 'انتقال به بازیافت',
      tone: 'danger',
      onConfirm: () => softDeleteMachine(machine.id),
    });
  };

  const handleExport = (format: 'xlsx' | 'csv') => {
    const targets =
      selectedIds.length > 0
        ? filteredMachines.filter((m) => selectedIds.includes(m.id))
        : filteredMachines;
    exportMachinesToSpreadsheet(targets, fields, statuses, settings, format);
  };

  return (
    <div className="space-y-4">
      {/* Header Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h1 className="text-lg sm:text-xl font-extrabold text-slate-900 dark:text-white">
            فهرست دستگاه‌های صنعتی ({toPersianDigits(filteredMachines.length)})
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            مدیریت وضعیت اورهال، قیمت‌گذاری و اشتراک‌گذاری با مشتریان
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 min-w-0">
          {/* Segmented Layout Switcher (2-up, 3-up, 4-up Photo-First, Table) */}
          <div
            role="group"
            aria-label="انتخاب تعداد کارت در هر ردیف"
            className="inline-flex flex-wrap max-w-full items-center bg-slate-200/70 dark:bg-slate-800 p-1 rounded-xl gap-0.5"
          >
            <button
              type="button"
              onClick={() => setLayoutMode('cols-2')}
              aria-pressed={layoutMode === 'cols-2'}
              title="چینش ۲ تایی در هر ردیف (کارت بزرگ)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                layoutMode === 'cols-2'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Columns2 className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono-num">۲ تایی</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('cols-3')}
              aria-pressed={layoutMode === 'cols-3'}
              title="چینش ۳ تایی در هر ردیف (کارت متوسط)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                layoutMode === 'cols-3'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Columns3 className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono-num">۳ تایی</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('cols-4')}
              aria-pressed={layoutMode === 'cols-4'}
              title="چینش ۴ تایی در هر ردیف (کارت کوچک)"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                layoutMode === 'cols-4'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Grid2x2 className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono-num">۴ تایی</span>
            </button>
            <button
              type="button"
              onClick={() => setLayoutMode('table')}
              aria-pressed={layoutMode === 'table'}
              title="نمای جدولی"
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap ${
                layoutMode === 'table'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Table2 className="w-3.5 h-3.5 shrink-0" />
              <span>جدول</span>
            </button>
          </div>

          {canEdit && (
            <button
              type="button"
              onClick={() => openMachineForm()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white text-xs font-bold whitespace-nowrap"
            >
              <Plus className="w-4 h-4 shrink-0" />
              <span>ثبت دستگاه جدید</span>
            </button>
          )}
        </div>
      </div>

      {/* Bulk Actions Bar */}
      {selectedIds.length > 0 && (
        <div className="rounded-xl bg-[#0B1F4B] text-white px-4 py-3 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-3">
            <span className="font-semibold font-mono-num">
              {toPersianDigits(selectedIds.length)} مورد انتخاب شده
            </span>
          </div>
          <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => openBaleQuickSend(selectedIds)}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white font-bold whitespace-nowrap"
              >
                <Send className="w-3.5 h-3.5 shrink-0" />
                <span>ارسال در بله ({toPersianDigits(selectedIds.length)})</span>
              </button>
              <button
                type="button"
                onClick={() => handleExport('csv')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white/15 hover:bg-white/25 font-semibold whitespace-nowrap"
              >
                <FileDown className="w-3.5 h-3.5 shrink-0" />
                <span>خروجی CSV</span>
              </button>
              {canEdit && (
                <button
                  type="button"
                  onClick={handleBulkDelete}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 font-semibold whitespace-nowrap"
                >
                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                  <span>انتقال به بازیافت</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setSelectedIds([])}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-blue-200 hover:text-white hover:bg-white/10 font-medium whitespace-nowrap"
              >
                <X className="w-3.5 h-3.5 shrink-0" />
                <span>لغو انتخاب</span>
              </button>
          </div>
        </div>
      )}

      {/* Empty State */}
      {filteredMachines.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-12 text-center">
          <p className="text-sm font-semibold text-slate-700 dark:text-slate-200">
            {globalSearch.trim()
              ? 'هیچ دستگاهی مطابق با عبارت جستجو یافت نشد.'
              : 'هنوز دستگاهی در سامانه ثبت نشده است.'}
          </p>
          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
            {globalSearch.trim()
              ? 'عبارت جستجو را تغییر دهید یا جستجو را پاک کنید.'
              : 'برای شروع، اولین دستگاه خود را ثبت کنید.'}
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            {globalSearch.trim() && (
              <button
                type="button"
                onClick={() => setGlobalSearch('')}
                className="inline-flex items-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-4 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800"
              >
                <X className="w-3.5 h-3.5" />
                <span>پاک کردن جستجو</span>
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={() => openMachineForm()}
                className="inline-flex items-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-4 py-2 text-xs font-bold"
              >
                <Plus className="w-4 h-4" />
                <span>ثبت اولین دستگاه</span>
              </button>
            )}
          </div>
        </div>
      ) : layoutMode !== 'table' ? (
        /* Card Grid View (Strict 2-up, 3-up, or 4-up per row with progressive sizing) */
        <div
          className={
            layoutMode === 'cols-2'
              ? 'grid grid-cols-2 gap-3 sm:gap-4'
              : layoutMode === 'cols-3'
              ? 'grid grid-cols-3 gap-2 sm:gap-3'
              : 'grid grid-cols-4 gap-1.5 sm:gap-2.5'
          }
        >
          {filteredMachines.map((m) => (
            <div key={m.id} className="flex min-w-0">
              <div className="w-full flex flex-col min-w-0">
                <MachineGridCard
                  machine={m}
                  statuses={statuses}
                  settings={settings}
                  cardConfig={cardConfig}
                  isSelected={selectedIds.includes(m.id)}
                  canEdit={canEdit}
                  cardDensity={layoutMode}
                  onToggleSelect={toggleSelect}
                  onOpenProfile={(id) => setActivePage('profile', id)}
                  onOpenDriveGallery={(id) => setActivePage('drive-gallery', id)}
                  onStatusChange={handleStatusSelect}
                  onOpenQr={setQrLabelMachineId}
                  onOpenShare={setShareWizardMachineId}
                  onSendBale={(id) => openBaleQuickSend([id])}
                  onDuplicate={(id) => duplicateMachine(id)}
                  onSoftDelete={requestSoftDelete}
                />
              </div>
            </div>
          ))}
        </div>
      ) : (
        /* Responsive Pro Table View (Zero Horizontal Scroll) */
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 overflow-hidden">
          {/* Mobile / Narrow Tablet List (< md) */}
          <div className="md:hidden divide-y divide-slate-100 dark:divide-slate-800">
            {filteredMachines.map((m) => {
              const st = statuses.find((s) => s.id === m.statusId);
              const cover = m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0];
              const custLabel = customerMap.get(m.id);
              const isRowMenuOpen = openRowMenuId === m.id;
              return (
                <div key={m.id} className="p-3.5 space-y-2.5">
                  <div className="flex items-start gap-2.5">
                    <input
                      type="checkbox"
                      checked={selectedIds.includes(m.id)}
                      onChange={() => toggleSelect(m.id)}
                      aria-label={m.model}
                      className="mt-1 shrink-0"
                    />
                    <button
                      type="button"
                      onClick={() => setActivePage('profile', m.id)}
                      className="flex items-center gap-2.5 text-right min-w-0 flex-1"
                    >
                      <div className="w-12 h-12 rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                        <DriveImage
                          src={cover?.url}
                          thumbnailUrl={cover?.thumbnailUrl}
                          driveFileId={cover?.driveFileId}
                          alt={m.model}
                        />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="font-bold text-xs text-slate-900 dark:text-white truncate">
                          {m.model}
                        </div>
                        <div className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5">
                          {m.brand} · {m.machineType}
                          {m.specs.year ? ` · ${toPersianDigits(String(m.specs.year))}` : ''}
                        </div>
                        {custLabel && (
                          <div className="text-[11px] text-slate-500 truncate mt-0.5">
                            مشتری: {custLabel}
                          </div>
                        )}
                      </div>
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <select
                        disabled={!canEdit}
                        value={m.statusId}
                        onChange={(e) => handleStatusSelect(m, e.target.value)}
                        style={{ color: st?.color }}
                        className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-2 py-1 text-[11px] font-bold max-w-[125px]"
                      >
                        {statuses.map((s) => (
                          <option key={s.id} value={s.id} className="text-slate-900">
                            {s.label}
                          </option>
                        ))}
                      </select>
                      <span className="text-xs font-extrabold font-mono-num text-[var(--rcg-accent)] truncate">
                        {formatPrice(Number(m.specs.salePrice), settings.currency)}
                      </span>
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => openBaleQuickSend([m.id])}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 bg-emerald-50/70 dark:bg-emerald-950/40 whitespace-nowrap"
                      >
                        <Send className="w-3 h-3 shrink-0" />
                        <span>بله</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => setShareWizardMachineId(m.id)}
                        className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 whitespace-nowrap"
                      >
                        <Share2 className="w-3 h-3 shrink-0" />
                        <span>اشتراک</span>
                      </button>
                      <div className="relative" data-row-action-menu="true">
                        <button
                          type="button"
                          onClick={() => setOpenRowMenuId(isRowMenuOpen ? null : m.id)}
                          aria-expanded={isRowMenuOpen}
                          aria-haspopup="menu"
                          aria-label="عملیات بیشتر"
                          className="p-1.5 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
                        >
                          <MoreVertical className="w-4 h-4" />
                        </button>
                        {isRowMenuOpen && (
                          <div
                            role="menu"
                            className="absolute left-0 bottom-full mb-1 w-48 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-40 text-xs"
                          >
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                setActivePage('profile', m.id);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                            >
                              <Eye className="w-3.5 h-3.5 shrink-0" />
                              <span>مشاهده پروفایل</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                setQrLabelMachineId(m.id);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                            >
                              <QrCode className="w-3.5 h-3.5 shrink-0" />
                              <span>برچسب و کد QR</span>
                            </button>
                            <button
                              type="button"
                              role="menuitem"
                              onClick={() => {
                                setOpenRowMenuId(null);
                                setActivePage('drive-gallery', m.id);
                              }}
                              className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                            >
                              <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                              <span>گالری پوشه درایو</span>
                            </button>
                            {canEdit && (
                              <>
                                <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    duplicateMachine(m.id);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                                >
                                  <Copy className="w-3.5 h-3.5 shrink-0" />
                                  <span>ایجاد رونوشت (کپی)</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    requestSoftDelete(m);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium"
                                >
                                  <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                  <span>انتقال به بازیافت</span>
                                </button>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Desktop Fit-to-Frame Table (>= md, Zero Horizontal Scroll) */}
          <div className="hidden md:block">
            <table className="w-full text-right text-xs">
              <thead className="bg-slate-50 dark:bg-slate-800/70 border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                <tr>
                  <th className="p-2.5 w-9">
                    <input
                      type="checkbox"
                      checked={selectedIds.length === filteredMachines.length && filteredMachines.length > 0}
                      onChange={(e) =>
                        setSelectedIds(e.target.checked ? filteredMachines.map((m) => m.id) : [])
                      }
                      aria-label="انتخاب همه"
                    />
                  </th>
                  <th className="p-2.5 font-semibold">مدل و مشخصات</th>
                  <th className="p-2.5 font-semibold hidden lg:table-cell">مشتری / خریدار</th>
                  <th className="p-2.5 font-semibold hidden xl:table-cell">سال</th>
                  <th className="p-2.5 font-semibold">وضعیت</th>
                  <th className="p-2.5 font-semibold">قیمت فروش</th>
                  <th className="p-2.5 font-semibold hidden 2xl:table-cell">بروزرسانی</th>
                  <th className="p-2.5 font-semibold text-left">عملیات</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                {filteredMachines.map((m, rowIdx) => {
                  const st = statuses.find((s) => s.id === m.statusId);
                  const cover = m.photos.find((p) => p.id === m.coverPhotoId) || m.photos[0];
                  const custLabel = customerMap.get(m.id);
                  const isRowMenuOpen = openRowMenuId === m.id;
                  const openUpwards = rowIdx >= filteredMachines.length - 2 && filteredMachines.length > 2;
                  return (
                    <tr
                      key={m.id}
                      className="hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors"
                    >
                      <td className="p-2.5">
                        <input
                          type="checkbox"
                          checked={selectedIds.includes(m.id)}
                          onChange={() => toggleSelect(m.id)}
                          aria-label={m.model}
                        />
                      </td>
                      <td className="p-2.5 min-w-0">
                        <button
                          type="button"
                          onClick={() => setActivePage('profile', m.id)}
                          className="flex items-center gap-2 text-right group min-w-0"
                        >
                          <div className="w-10 h-10 rounded-lg overflow-hidden bg-slate-100 dark:bg-slate-800 shrink-0">
                            <DriveImage
                              src={cover?.url}
                              thumbnailUrl={cover?.thumbnailUrl}
                              driveFileId={cover?.driveFileId}
                              alt={m.model}
                            />
                          </div>
                          <div className="min-w-0">
                            <div className="font-bold text-slate-900 dark:text-white group-hover:text-[var(--rcg-accent)] truncate max-w-[200px] lg:max-w-[240px]">
                              {m.model}
                            </div>
                            <div className="text-[11px] text-slate-500 truncate max-w-[200px] lg:max-w-[240px]">
                              {m.brand} · {m.machineType}
                              {m.specs.serialNumber ? ` · ${m.specs.serialNumber}` : ''}
                            </div>
                          </div>
                        </button>
                      </td>
                      <td className="p-2.5 text-slate-700 dark:text-slate-200 font-medium hidden lg:table-cell max-w-[140px] truncate">
                        {custLabel || '—'}
                      </td>
                      <td className="p-2.5 font-mono-num text-slate-600 dark:text-slate-300 hidden xl:table-cell">
                        {m.specs.year ? toPersianDigits(String(m.specs.year)) : '—'}
                      </td>
                      <td className="p-2.5">
                        <select
                          disabled={!canEdit}
                          value={m.statusId}
                          onChange={(e) => handleStatusSelect(m, e.target.value)}
                          style={{ color: st?.color }}
                          className="rounded-lg border border-slate-200 dark:border-slate-700 bg-transparent px-2 py-1 text-[11px] font-bold max-w-[120px]"
                        >
                          {statuses.map((s) => (
                            <option key={s.id} value={s.id} className="text-slate-900">
                              {s.label}
                            </option>
                          ))}
                        </select>
                      </td>
                      <td className="p-2.5 font-mono-num font-bold text-slate-900 dark:text-white">
                        {formatPrice(Number(m.specs.salePrice), settings.currency)}
                      </td>
                      <td className="p-2.5 font-mono-num text-slate-500 hidden 2xl:table-cell">
                        {formatDate(m.updatedAt, settings.calendar)}
                      </td>
                      <td className="p-2.5">
                        <div className="flex items-center justify-end gap-1">
                          <button
                            type="button"
                            onClick={() => openBaleQuickSend([m.id])}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/40 whitespace-nowrap"
                            title="ارسال آلبوم و مشخصات در بله"
                          >
                            <Send className="w-3.5 h-3.5 shrink-0" />
                            <span>بله</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setShareWizardMachineId(m.id)}
                            className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[var(--rcg-accent)] hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
                            title="اشتراک‌گذاری"
                          >
                            <Share2 className="w-3.5 h-3.5 shrink-0" />
                            <span className="hidden xl:inline">اشتراک</span>
                          </button>

                          <div className="relative" data-row-action-menu="true">
                            <button
                              type="button"
                              onClick={() => setOpenRowMenuId(isRowMenuOpen ? null : m.id)}
                              aria-expanded={isRowMenuOpen}
                              aria-haspopup="menu"
                              aria-label="عملیات بیشتر"
                              className="p-1.5 rounded-lg text-slate-500 hover:text-slate-800 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {isRowMenuOpen && (
                              <div
                                role="menu"
                                className={`absolute left-0 ${
                                  openUpwards ? 'bottom-full mb-1' : 'top-full mt-1'
                                } w-48 max-w-[calc(100vw-2rem)] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 shadow-lg p-1.5 z-40 text-xs`}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    setActivePage('profile', m.id);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                                >
                                  <Eye className="w-3.5 h-3.5 shrink-0" />
                                  <span>مشاهده پروفایل</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    setQrLabelMachineId(m.id);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                                >
                                  <QrCode className="w-3.5 h-3.5 shrink-0" />
                                  <span>برچسب و کد QR</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenRowMenuId(null);
                                    setActivePage('drive-gallery', m.id);
                                  }}
                                  className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                                >
                                  <FolderOpen className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                                  <span>گالری پوشه درایو</span>
                                </button>
                                {canEdit && (
                                  <>
                                    <div className="my-1 border-t border-slate-100 dark:border-slate-800" />
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenRowMenuId(null);
                                        duplicateMachine(m.id);
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 font-medium"
                                    >
                                      <Copy className="w-3.5 h-3.5 shrink-0" />
                                      <span>ایجاد رونوشت (کپی)</span>
                                    </button>
                                    <button
                                      type="button"
                                      role="menuitem"
                                      onClick={() => {
                                        setOpenRowMenuId(null);
                                        requestSoftDelete(m);
                                      }}
                                      className="w-full flex items-center gap-2 px-2.5 py-2 rounded-lg text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 font-medium"
                                    >
                                      <Trash2 className="w-3.5 h-3.5 shrink-0" />
                                      <span>انتقال به بازیافت</span>
                                    </button>
                                  </>
                                )}
                              </div>
                            )}
                          </div>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      )}

      <SoldInfoModal
        machine={soldTargetMachine}
        onClose={() => setSoldTargetMachine(null)}
        onConfirm={(details) => {
          if (soldTargetMachine) {
            changeMachineStatus(soldTargetMachine.id, 'sold', details);
          }
          setSoldTargetMachine(null);
        }}
      />
    </div>
  );
};
