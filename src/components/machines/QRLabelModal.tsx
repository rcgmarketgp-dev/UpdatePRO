import React, { useEffect, useState } from 'react';
import { Printer, X, Download, Eye, Share2 } from 'lucide-react';
import { useAppStore } from '../../store/useAppStore';
import {
  buildPlainTextShare,
  generateQRCodeDataUrl,
  machinePhotosToFiles,
  triggerMultiFileDownload,
} from '../../services/shareService';
import { toPersianDigits } from '../../utils/jalali';

export const QRLabelModal: React.FC<{ onOpenQrShowcase?: (machineId: string) => void }> = ({
  onOpenQrShowcase,
}) => {
  const {
    qrLabelMachineId,
    setQrLabelMachineId,
    machines,
    fields,
    statuses,
    settings,
    addToast,
  } = useAppStore();
  const machine = machines.find((m) => m.id === qrLabelMachineId);
  const [qrUrl, setQrUrl] = useState('');
  const [sharing, setSharing] = useState(false);

  const targetUrl = machine ? `${window.location.origin}/?qr=${machine.id}` : '';

  useEffect(() => {
    if (!machine) return;
    generateQRCodeDataUrl(`${window.location.origin}/?qr=${machine.id}`).then(setQrUrl);
  }, [machine?.id]);

  if (!machine) return null;

  const st = statuses.find((s) => s.id === machine.statusId);

  const handlePrint = () => {
    window.print();
  };

  const handleDownload = () => {
    if (!qrUrl) return;
    const a = document.createElement('a');
    a.href = qrUrl;
    a.download = `QR-${machine.model}.png`;
    a.click();
  };

  const handleSharePageAsMessage = async () => {
    setSharing(true);
    try {
      const text = buildPlainTextShare({
        machine,
        fields,
        selectedFieldKeys: fields
          .filter((f) => f.visible && f.key !== 'purchasePrice')
          .map((f) => f.key),
        statusLabel: st?.label || '',
        settings,
        includePrice: true,
        includeStatus: true,
        includeContact: true,
        publicLink: targetUrl,
      });

      await navigator.clipboard?.writeText(text).catch(() => {});
      const files =
        machine.photos.length > 0 ? await machinePhotosToFiles(machine.photos) : [];

      if (
        files.length > 0 &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files })
      ) {
        await navigator.share({
          title: machine.model,
          text,
          files,
        });
        addToast('صفحه و عکس‌های دستگاه به صورت پیام به اشتراک گذاشته شد.', 'success');
        return;
      }

      if (typeof navigator.share === 'function' && files.length === 0) {
        await navigator.share({
          title: machine.model,
          text,
          url: targetUrl,
        });
        return;
      }

      if (files.length > 0) {
        triggerMultiFileDownload(files);
        addToast(
          `متن کامل کپی شد و ${toPersianDigits(files.length)} عکس دستگاه برای ارسال دانلود گردید.`,
          'info'
        );
      } else {
        addToast('متن کامل و لینک QR کپی شد.', 'success');
      }
    } catch (err) {
      if (err instanceof Error && err.name === 'AbortError') return;
      addToast('متن کامل و لینک QR در حافظه کپی شد.', 'info');
    } finally {
      setSharing(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[95] flex items-center justify-center bg-slate-950/60 backdrop-blur-xs p-4">
      <div className="w-full max-w-sm rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-6 space-y-4">
        <div className="flex items-center justify-between no-print">
          <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
            برچسب QR کاتالوگ دستگاه
          </h2>
          <button
            type="button"
            onClick={() => setQrLabelMachineId(null)}
            title="بستن"
            aria-label="بستن"
            className="p-1.5 rounded-lg text-slate-400 hover:text-slate-600"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-2xl border-2 border-[#0B1F4B] bg-white text-slate-900 p-5 text-center space-y-2.5">
          <div className="text-xs font-extrabold text-[#0B1F4B]">{settings.companyName}</div>
          {qrUrl?.trim() && <img src={qrUrl.trim()} alt={machine.model} className="w-44 h-44 mx-auto" />}
          <div className="text-sm font-extrabold text-slate-900">{machine.model}</div>
          <div className="text-xs text-slate-600">
            {machine.brand} · {machine.machineType}
          </div>
          {machine.specs.serialNumber && (
            <div className="text-[11px] font-mono-num text-slate-500">
              S/N: {String(machine.specs.serialNumber)}
            </div>
          )}
          <div className="text-[10px] text-slate-400">
            اسکن برای مشاهده گالری ورق‌زدنی ({toPersianDigits(machine.photos.length)} عکس) و مشخصات
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 no-print pt-1">
          {onOpenQrShowcase && (
            <button
              type="button"
              onClick={() => {
                const id = machine.id;
                setQrLabelMachineId(null);
                onOpenQrShowcase(id);
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] hover:bg-[var(--rcg-accent-hover)] text-white px-3 py-2.5 text-xs font-bold whitespace-nowrap"
            >
              <Eye className="w-4 h-4" />
              <span>صفحه کاتالوگ QR</span>
            </button>
          )}
          <button
            type="button"
            disabled={sharing}
            onClick={handleSharePageAsMessage}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-2.5 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
          >
            <Share2 className={`w-4 h-4 ${sharing ? 'animate-pulse' : ''}`} />
            <span>{sharing ? 'در حال ارسال...' : 'ارسال پیام و لینک'}</span>
          </button>
          <button
            type="button"
            onClick={handlePrint}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white px-3 py-2.5 text-xs font-bold hover:opacity-95 whitespace-nowrap"
          >
            <Printer className="w-4 h-4" />
            <span>چاپ برچسب</span>
          </button>
          <button
            type="button"
            onClick={handleDownload}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 px-3 py-2.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            <span>دانلود تصویر PNG</span>
          </button>
        </div>
      </div>
    </div>
  );
};
