import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import QRCode from 'qrcode';
import { AppSettings, FieldDefinition, Machine, MachinePhoto, StatusDefinition } from '../types';
import {
  DEFAULT_EMAIL_SUBJECT_TEMPLATE,
  DEFAULT_SHARE_CAPTION_TEMPLATE,
  LEGACY_SHARE_CAPTION_TEMPLATE,
} from '../utils/defaults';
import { formatDate, formatPrice } from '../utils/jalali';
import { getAccessToken } from './googleAuth';
import { fetchDriveImageDataUrl } from './driveService';

export async function generateQRCodeDataUrl(url: string): Promise<string> {
  return QRCode.toDataURL(url, {
    width: 320,
    margin: 2,
    color: {
      dark: '#0B1F4B',
      light: '#FFFFFF',
    },
  });
}

const MODERN_COLOR_FN_RE = /(?:oklch|oklab|color-mix|lch|lab|color)\(/i;

let sharedColorCanvas: HTMLCanvasElement | null = null;

function cssColorToRgba(colorValue: string): string {
  if (!colorValue || !MODERN_COLOR_FN_RE.test(colorValue)) {
    return colorValue;
  }
  if (!sharedColorCanvas) {
    sharedColorCanvas = document.createElement('canvas');
    sharedColorCanvas.width = 1;
    sharedColorCanvas.height = 1;
  }
  const ctx = sharedColorCanvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return 'transparent';
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0)';
  ctx.fillStyle = colorValue;
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  const a = data[3];
  if (a === 0) return 'transparent';
  const alpha = a / 255;
  // Un-premultiply sRGB channels when semi-transparent
  const r = alpha < 1 ? Math.min(255, Math.round(data[0] / alpha)) : data[0];
  const g = alpha < 1 ? Math.min(255, Math.round(data[1] / alpha)) : data[1];
  const b = alpha < 1 ? Math.min(255, Math.round(data[2] / alpha)) : data[2];
  if (a === 255) return `rgb(${r}, ${g}, ${b})`;
  return `rgba(${r}, ${g}, ${b}, ${Number(alpha.toFixed(3))})`;
}

function normalizeCssValue(value: string): string {
  if (!value || !MODERN_COLOR_FN_RE.test(value)) return value;
  let out = '';
  let i = 0;
  while (i < value.length) {
    const slice = value.slice(i);
    const match = /^(?:oklch|oklab|color-mix|lch|lab|color)\(/i.exec(slice);
    if (!match) {
      out += value[i];
      i += 1;
      continue;
    }
    let depth = 1;
    let j = i + match[0].length;
    while (j < value.length && depth > 0) {
      if (value[j] === '(') depth += 1;
      else if (value[j] === ')') depth -= 1;
      j += 1;
    }
    const expr = value.slice(i, j);
    out += cssColorToRgba(expr);
    i = j;
  }
  return out;
}

const COLOR_STYLE_PROPS: Array<{ camel: keyof CSSStyleDeclaration; kebab: string }> = [
  { camel: 'color', kebab: 'color' },
  { camel: 'backgroundColor', kebab: 'background-color' },
  { camel: 'borderTopColor', kebab: 'border-top-color' },
  { camel: 'borderRightColor', kebab: 'border-right-color' },
  { camel: 'borderBottomColor', kebab: 'border-bottom-color' },
  { camel: 'borderLeftColor', kebab: 'border-left-color' },
  { camel: 'outlineColor', kebab: 'outline-color' },
  { camel: 'textDecorationColor', kebab: 'text-decoration-color' },
  { camel: 'columnRuleColor', kebab: 'column-rule-color' },
  { camel: 'backgroundImage', kebab: 'background-image' },
  { camel: 'boxShadow', kebab: 'box-shadow' },
  { camel: 'textShadow', kebab: 'text-shadow' },
  { camel: 'fill', kebab: 'fill' },
  { camel: 'stroke', kebab: 'stroke' },
];

function sanitizeSubtreeColors(doc: Document, rootEl: HTMLElement): void {
  const win = doc.defaultView || window;
  const targets: Element[] = [
    doc.documentElement,
    doc.body,
    rootEl,
    ...Array.from(rootEl.querySelectorAll('*')),
  ].filter((el): el is Element => Boolean(el));

  for (const el of targets) {
    const computed = win.getComputedStyle(el);
    const styleTarget = (el as HTMLElement | SVGElement).style;
    if (!styleTarget) continue;

    for (const { camel, kebab } of COLOR_STYLE_PROPS) {
      const raw = computed[camel];
      if (typeof raw === 'string' && MODERN_COLOR_FN_RE.test(raw)) {
        const normalized = normalizeCssValue(raw);
        styleTarget.setProperty(kebab, normalized, 'important');
      }
    }
  }
}

async function renderElementToCanvas(element: HTMLElement): Promise<HTMLCanvasElement> {
  const htmlEl = document.documentElement;
  const bodyEl = document.body;
  const prevHtmlBg = htmlEl.style.backgroundColor;
  const prevBodyBg = bodyEl.style.backgroundColor;

  // html2canvas reads ownerDocument.documentElement & body computed backgroundColor BEFORE onclone runs.
  const htmlComputedBg = getComputedStyle(htmlEl).backgroundColor;
  const bodyComputedBg = getComputedStyle(bodyEl).backgroundColor;
  if (MODERN_COLOR_FN_RE.test(htmlComputedBg)) {
    htmlEl.style.backgroundColor = normalizeCssValue(htmlComputedBg);
  }
  if (MODERN_COLOR_FN_RE.test(bodyComputedBg)) {
    bodyEl.style.backgroundColor = normalizeCssValue(bodyComputedBg);
  }

  try {
    return await html2canvas(element, {
      scale: 2,
      useCORS: true,
      allowTaint: true,
      backgroundColor: '#ffffff',
      onclone: (clonedDoc, clonedElement) => {
        sanitizeSubtreeColors(clonedDoc, clonedElement);
      },
    });
  } finally {
    htmlEl.style.backgroundColor = prevHtmlBg;
    bodyEl.style.backgroundColor = prevBodyBg;
  }
}

export async function captureElementToPngDataUrl(element: HTMLElement): Promise<string> {
  const canvas = await renderElementToCanvas(element);
  return canvas.toDataURL('image/png');
}

export async function exportElementToPDF(element: HTMLElement, fileName: string): Promise<void> {
  const canvas = await renderElementToCanvas(element);
  const imgData = canvas.toDataURL('image/jpeg', 0.94);
  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: 'a4',
  });

  const pageWidth = pdf.internal.pageSize.getWidth();
  const pageHeight = pdf.internal.pageSize.getHeight();
  const ratio = Math.min(pageWidth / canvas.width, (pageHeight - 12) / canvas.height);
  const imgW = canvas.width * ratio;
  const imgH = canvas.height * ratio;
  const offsetX = (pageWidth - imgW) / 2;

  pdf.addImage(imgData, 'JPEG', offsetX, 6, imgW, imgH);
  pdf.save(fileName);
}

export function dataUrlToFile(dataUrl: string, fileName: string): File {
  const arr = dataUrl.split(',');
  const mimeMatch = arr[0].match(/:(.*?);/);
  const mime = mimeMatch ? mimeMatch[1] : 'image/png';
  const bstr = atob(arr[1]);
  let n = bstr.length;
  const u8arr = new Uint8Array(n);
  while (n--) {
    u8arr[n] = bstr.charCodeAt(n);
  }
  return new File([u8arr], fileName, { type: mime });
}

export async function machinePhotoToFile(
  photo: MachinePhoto,
  index: number
): Promise<File | null> {
  const baseName = (photo.name || `photo-${index + 1}.jpg`).replace(/[^\w.\-آ-ی]/g, '_');
  const fileName = baseName.includes('.') ? `${index + 1}-${baseName}` : `${index + 1}-${baseName}.jpg`;

  try {
    if (photo.url && photo.url.startsWith('data:')) {
      return dataUrlToFile(photo.url, fileName);
    }

    if (photo.driveFileId) {
      const token = getAccessToken();
      if (token) {
        const dataUrl = await fetchDriveImageDataUrl(token, photo.driveFileId);
        if (dataUrl && dataUrl.startsWith('data:')) {
          return dataUrlToFile(dataUrl, fileName);
        }
      }
    }

    const sourceUrl = photo.url || photo.thumbnailUrl;
    if (!sourceUrl) return null;

    const res = await fetch(sourceUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    const mimeType = blob.type && blob.type.startsWith('image/') ? blob.type : 'image/jpeg';
    return new File([blob], fileName, { type: mimeType });
  } catch {
    // Fallback to thumbnailUrl if primary URL failed CORS
    if (photo.thumbnailUrl && photo.thumbnailUrl !== photo.url) {
      try {
        const res = await fetch(photo.thumbnailUrl);
        if (res.ok) {
          const blob = await res.blob();
          return new File([blob], fileName, { type: blob.type || 'image/jpeg' });
        }
      } catch {
        return null;
      }
    }
    return null;
  }
}

export async function machinePhotosToFiles(photos: MachinePhoto[]): Promise<File[]> {
  const results = await Promise.all(photos.map((p, idx) => machinePhotoToFile(p, idx)));
  return results.filter((f): f is File => Boolean(f));
}

export function triggerMultiFileDownload(files: File[]): void {
  files.forEach((file, index) => {
    setTimeout(() => {
      const url = URL.createObjectURL(file);
      const a = document.createElement('a');
      a.href = url;
      a.download = file.name;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      setTimeout(() => URL.revokeObjectURL(url), 4000);
    }, index * 180);
  });
}

export function getStandardShareFieldKeys(fields: FieldDefinition[]): string[] {
  return [...fields]
    .filter((f) => f.visible && f.key !== 'purchasePrice')
    .sort((a, b) => a.order - b.order)
    .map((f) => f.key);
}

export function resolveEffectiveCaptionTemplate(rawTemplate?: string): string {
  const trimmed = (rawTemplate || '').trim();
  if (!trimmed || trimmed === LEGACY_SHARE_CAPTION_TEMPLATE.trim()) {
    return DEFAULT_SHARE_CAPTION_TEMPLATE;
  }
  return trimmed;
}

export function buildPlainTextShare(options: {
  machine: Machine;
  fields: FieldDefinition[];
  selectedFieldKeys: string[];
  statusLabel: string;
  settings: AppSettings;
  includePrice: boolean;
  includeStatus: boolean;
  includeContact: boolean;
  publicLink?: string;
}): string {
  const {
    machine,
    fields,
    selectedFieldKeys,
    statusLabel,
    settings,
    includePrice,
    includeStatus,
    includeContact,
    publicLink,
  } = options;

  const specLines: string[] = [];
  [...fields]
    .sort((a, b) => a.order - b.order)
    .filter(
      (f) =>
        selectedFieldKeys.includes(f.key) &&
        f.key !== 'model' &&
        f.key !== 'brand' &&
        f.key !== 'machineType' &&
        f.key !== 'year' &&
        f.key !== 'purchasePrice' &&
        f.key !== 'salePrice'
    )
    .forEach((f) => {
      const val = machine.specs[f.key];
      if (val === undefined || val === '' || val === null) return;
      const displayVal =
        f.type === 'price'
          ? formatPrice(Number(val), settings.currency)
          : Array.isArray(val)
          ? val.join('، ')
          : typeof val === 'boolean'
          ? val
            ? 'بله'
            : 'خیر'
          : `${val}${f.unit ? ` ${f.unit}` : ''}`;
      specLines.push(`▫️ ${f.label}: ${displayVal}`);
    });

  const yearVal = machine.specs.year ? String(machine.specs.year) : '';
  const yearLine = yearVal ? `📅 سال ساخت: ${yearVal}` : '';
  const statusLine = includeStatus && statusLabel ? `📌 وضعیت: ${statusLabel}` : '';
  const specsList = specLines.join('\n');
  const specsSection = specLines.length > 0 ? `📋 مشخصات فنی:\n${specsList}` : '';

  const priceFormatted =
    includePrice && machine.specs.salePrice
      ? formatPrice(Number(machine.specs.salePrice), settings.currency)
      : '';
  const priceLine = priceFormatted ? `💰 قیمت فروش: ${priceFormatted}` : '';

  const linkLine = publicLink ? `🔗 کاتالوگ آنلاین و تصاویر: ${publicLink}` : '';

  const contactParts: string[] = [];
  if (includeContact) {
    if (settings.companyName) contactParts.push(`🏢 ${settings.companyName}`);
    if (settings.contactPhone) contactParts.push(`📞 تماس: ${settings.contactPhone}`);
    if (settings.contactAddress) contactParts.push(`📍 نشانی: ${settings.contactAddress}`);
  }
  const contactSection = contactParts.join('\n');
  const dateStr = formatDate(new Date().toISOString(), settings.calendar);

  const template = resolveEffectiveCaptionTemplate(settings.shareCaptionTemplate);

  const replacements: Record<string, string> = {
    '{{model}}': machine.model || '—',
    '{{brand}}': machine.brand || '—',
    '{{machineType}}': machine.machineType || '—',
    '{{year}}': yearVal || '—',
    '{{yearLine}}': yearLine,
    '{{status}}': statusLabel || '',
    '{{statusLine}}': statusLine,
    '{{specs}}': specsList,
    '{{specsSection}}': specsSection,
    '{{price}}': priceFormatted,
    '{{priceLine}}': priceLine,
    '{{link}}': publicLink || '',
    '{{linkLine}}': linkLine,
    '{{companyName}}': settings.companyName || '',
    '{{contactPhone}}': settings.contactPhone || '',
    '{{contactAddress}}': settings.contactAddress || '',
    '{{contactSection}}': contactSection,
    '{{date}}': dateStr,
  };

  const optionalLineTokens = new Set([
    '{{yearLine}}',
    '{{statusLine}}',
    '{{specsSection}}',
    '{{priceLine}}',
    '{{linkLine}}',
    '{{contactSection}}',
  ]);

  const rawLines = template.split('\n');
  const processedLines: string[] = [];

  for (const rawLine of rawLines) {
    const trimmedLine = rawLine.trim();
    if (optionalLineTokens.has(trimmedLine) && !replacements[trimmedLine]) {
      continue;
    }
    let line = rawLine;
    for (const [token, val] of Object.entries(replacements)) {
      if (line.includes(token)) {
        line = line.split(token).join(val);
      }
    }
    processedLines.push(line.trimEnd());
  }

  return processedLines
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .replace(/\n+(━+)\n+/g, '\n$1\n')
    .trim();
}

export function buildUnifiedMachineCaption(options: {
  machine: Machine;
  fields: FieldDefinition[];
  statuses: StatusDefinition[];
  settings: AppSettings;
  selectedFieldKeys?: string[];
  includePrice?: boolean;
  includeStatus?: boolean;
  includeContact?: boolean;
  publicLink?: string;
}): string {
  const {
    machine,
    fields,
    statuses,
    settings,
    selectedFieldKeys,
    includePrice = true,
    includeStatus = true,
    includeContact = true,
    publicLink,
  } = options;
  const statusLabel = statuses.find((s) => s.id === machine.statusId)?.label || '';
  return buildPlainTextShare({
    machine,
    fields,
    selectedFieldKeys: selectedFieldKeys ?? getStandardShareFieldKeys(fields),
    statusLabel,
    settings,
    includePrice,
    includeStatus,
    includeContact,
    publicLink,
  });
}

export function buildEmailSubject(machine: Machine, settings: AppSettings): string {
  const template = (settings.emailSubjectTemplate || '').trim() || DEFAULT_EMAIL_SUBJECT_TEMPLATE;
  return template
    .split('{{model}}')
    .join(machine.model || 'دستگاه صنعتی')
    .split('{{brand}}')
    .join(machine.brand || '')
    .split('{{machineType}}')
    .join(machine.machineType || '')
    .split('{{companyName}}')
    .join(settings.companyName || 'RCG')
    .replace(/\s+/g, ' ')
    .trim();
}

function uint8ToWrappedBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    const slice = bytes.subarray(i, i + CHUNK);
    binary += String.fromCharCode.apply(null, Array.from(slice));
  }
  const b64 = btoa(binary);
  return b64.match(/.{1,76}/g)?.join('\r\n') || b64;
}

function encodeRfc2047Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  const CHUNK = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return `=?UTF-8?B?${btoa(binary)}?=`;
}

export async function buildEmlEmailFile(options: {
  to?: string;
  subject: string;
  textBody: string;
  attachments: File[];
  fileName: string;
}): Promise<File> {
  const boundary = `----=_RCG_Part_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
  const bodyBytes = new TextEncoder().encode(options.textBody);
  const encodedBody = uint8ToWrappedBase64(bodyBytes);

  const lines: string[] = [
    'MIME-Version: 1.0',
    'X-Unsent: 1',
    `Date: ${new Date().toUTCString()}`,
  ];

  const cleanTo = (options.to || '').trim();
  if (cleanTo) {
    lines.push(`To: ${cleanTo}`);
  }
  lines.push(`Subject: ${encodeRfc2047Utf8(options.subject)}`);
  lines.push(`Content-Type: multipart/mixed; boundary="${boundary}"`);
  lines.push('');
  lines.push(`--${boundary}`);
  lines.push('Content-Type: text/plain; charset="UTF-8"');
  lines.push('Content-Transfer-Encoding: base64');
  lines.push('');
  lines.push(encodedBody);

  for (const file of options.attachments) {
    const buf = new Uint8Array(await file.arrayBuffer());
    const safeName = file.name.replace(/[\r\n"]/g, '_');
    const mime = file.type || 'image/jpeg';
    lines.push('');
    lines.push(`--${boundary}`);
    lines.push(`Content-Type: ${mime}; name="${encodeRfc2047Utf8(safeName)}"`);
    lines.push('Content-Transfer-Encoding: base64');
    lines.push(`Content-Disposition: attachment; filename="${encodeRfc2047Utf8(safeName)}"`);
    lines.push('');
    lines.push(uint8ToWrappedBase64(buf));
  }

  lines.push('');
  lines.push(`--${boundary}--`);
  lines.push('');

  const emlContent = lines.join('\r\n');
  return new File([emlContent], options.fileName, { type: 'message/rfc822' });
}

export function triggerFileDownload(file: File): void {
  const url = URL.createObjectURL(file);
  const a = document.createElement('a');
  a.href = url;
  a.download = file.name;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
