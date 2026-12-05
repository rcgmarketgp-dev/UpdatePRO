import { AppSettings, FieldDefinition, Machine, MachinePhoto } from '../types';
import { getAccessToken } from './googleAuth';
import { fetchDriveImageDataUrl } from './driveService';
import { formatPrice } from '../utils/jalali';
import { authFetch } from './authService';

export interface SpecLookupSource {
  title: string;
  uri: string;
}

export interface SpecLookupResult {
  specs: Record<string, string | number | boolean | string[]>;
  note: string;
  sources: SpecLookupSource[];
  usedImageAnalysis?: boolean;
  analyzedImageCount?: number;
  analyzedThumbnails?: string[];
  modelUsed?: string;
}

export interface PreparedAiImage {
  mimeType: string;
  data: string;
  previewDataUrl: string;
}

const PROTECTED_IDENTITY_KEYS = new Set(['model', 'brand', 'machineType', 'year']);
const NEVER_AUTO_FILL_KEYS = new Set([
  'serialNumber',
  'purchasePrice',
  'salePrice',
  'conditionNotes',
]);

export function isSpecValueEmpty(val: unknown): boolean {
  if (val === undefined || val === null) return true;
  if (typeof val === 'string') return val.trim() === '';
  if (Array.isArray(val)) return val.length === 0;
  return false;
}

export function getEligibleEmptySpecFields(
  fields: FieldDefinition[],
  currentSpecs: Record<string, unknown>,
  allowIdentityFromPhoto = false
): FieldDefinition[] {
  return [...fields]
    .filter((f) => f.visible)
    .filter((f) => !NEVER_AUTO_FILL_KEYS.has(f.key))
    .filter((f) => allowIdentityFromPhoto || !PROTECTED_IDENTITY_KEYS.has(f.key))
    .filter((f) => {
      const cat = f.category;
      return (
        cat === 'technical' ||
        cat === 'custom' ||
        !cat ||
        f.key === 'originCountry' ||
        (allowIdentityFromPhoto && PROTECTED_IDENTITY_KEYS.has(f.key))
      );
    })
    .filter((f) => isSpecValueEmpty(currentSpecs[f.key]))
    .sort((a, b) => a.order - b.order);
}

export function countPreservedUserFields(
  fields: FieldDefinition[],
  currentSpecs: Record<string, unknown>
): number {
  return fields.filter((f) => {
    if (NEVER_AUTO_FILL_KEYS.has(f.key)) return false;
    return !isSpecValueEmpty(currentSpecs[f.key]);
  }).length;
}

export function mergeOnlyEmptySpecs(
  currentSpecs: Record<string, string | number | boolean | string[]>,
  approvedSpecs: Record<string, string | number | boolean | string[]>,
  allowIdentityKeys = false
): Record<string, string | number | boolean | string[]> {
  const next = { ...currentSpecs };
  for (const [key, val] of Object.entries(approvedSpecs)) {
    if (NEVER_AUTO_FILL_KEYS.has(key)) continue;
    if (!allowIdentityKeys && PROTECTED_IDENTITY_KEYS.has(key)) continue;
    if (!isSpecValueEmpty(next[key])) continue;
    if (!isSpecValueEmpty(val)) {
      next[key] = val;
    }
  }
  return next;
}

async function resolvePhotoSourceDataUrl(photo: MachinePhoto): Promise<string | null> {
  if (photo.url && photo.url.startsWith('data:')) {
    return photo.url;
  }

  if (photo.driveFileId) {
    const token = getAccessToken();
    if (token) {
      try {
        const driveUrl = await fetchDriveImageDataUrl(token, photo.driveFileId);
        if (driveUrl && driveUrl.startsWith('data:')) return driveUrl;
      } catch {
        // fallback below
      }
    }
  }

  const candidateUrl = photo.url || photo.thumbnailUrl;
  if (!candidateUrl || candidateUrl === '#') return null;

  try {
    const res = await fetch(candidateUrl);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('read error'));
      reader.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

async function shrinkDataUrlForAi(dataUrl: string, maxDim = 1024): Promise<PreparedAiImage | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      let { width, height } = img;
      if (width > maxDim || height > maxDim) {
        const scale = Math.min(maxDim / width, maxDim / height);
        width = Math.max(1, Math.round(width * scale));
        height = Math.max(1, Math.round(height * scale));
      }
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        resolve(null);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.82);
      const base64 = jpegDataUrl.split(',')[1] || '';
      if (!base64) {
        resolve(null);
        return;
      }
      resolve({
        mimeType: 'image/jpeg',
        data: base64,
        previewDataUrl: jpegDataUrl,
      });
    };
    img.onerror = () => resolve(null);
    img.src = dataUrl;
  });
}

export async function prepareMachineImagesForAi(
  photos: MachinePhoto[],
  maxImages = 3
): Promise<PreparedAiImage[]> {
  if (!photos || photos.length === 0) return [];
  const chosen = photos.slice(0, maxImages);
  const prepared: PreparedAiImage[] = [];

  for (const photo of chosen) {
    const dataUrl = await resolvePhotoSourceDataUrl(photo);
    if (!dataUrl) continue;
    const shrunk = await shrinkDataUrlForAi(dataUrl);
    if (shrunk) {
      prepared.push(shrunk);
    }
  }
  return prepared;
}

export async function lookupMachineSpecs(params: {
  model: string;
  brand: string;
  machineType: string;
  year?: string | number;
  emptyFields: FieldDefinition[];
  photos?: MachinePhoto[];
}): Promise<SpecLookupResult> {
  const preparedImages = params.photos?.length
    ? await prepareMachineImagesForAi(params.photos, 3)
    : [];

  const res = await authFetch('/api/lookup-machine-specs', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model: params.model,
      brand: params.brand,
      machineType: params.machineType,
      year: params.year ?? '',
      emptyFields: params.emptyFields.map((f) => ({
        key: f.key,
        label: f.label,
        type: f.type,
        unit: f.unit,
        options: f.options,
      })),
      images: preparedImages.map((img) => ({
        mimeType: img.mimeType,
        data: img.data,
      })),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    specs?: Record<string, string | number | boolean | string[]>;
    note?: string;
    sources?: SpecLookupSource[];
    usedImageAnalysis?: boolean;
    analyzedImageCount?: number;
    modelUsed?: string;
    error?: string;
  };

  if (!res.ok) {
    throw new Error(data.error || 'خطا در تحلیل یا دریافت مشخصات فنی از اینترنت');
  }

  return {
    specs: data.specs || {},
    note: data.note || '',
    sources: Array.isArray(data.sources) ? data.sources : [],
    usedImageAnalysis: Boolean(data.usedImageAnalysis),
    analyzedImageCount: data.analyzedImageCount ?? preparedImages.length,
    analyzedThumbnails: preparedImages.map((i) => i.previewDataUrl),
    modelUsed: data.modelUsed,
  };
}

export type AiAssistTask =
  | 'album-caption'
  | 'sales-caption'
  | 'overhaul-summary'
  | 'crm-followup';

export interface AiConnectionStatus {
  connected: boolean;
  primaryModel: string;
  fallbackModels: string[];
  alwaysOn: boolean;
}

export async function getAiConnectionStatus(): Promise<AiConnectionStatus> {
  const res = await authFetch('/api/ai/status');
  if (!res.ok) {
    return {
      connected: false,
      primaryModel: 'gemini-4-hydrogen',
      fallbackModels: ['gemini-3.1-flash-lite'],
      alwaysOn: true,
    };
  }
  return (await res.json()) as AiConnectionStatus;
}

export async function requestAiAssist(params: {
  task: AiAssistTask;
  payload: Record<string, unknown>;
  photos?: MachinePhoto[];
}): Promise<{ text: string; subject?: string; modelUsed?: string }> {
  const preparedImages = params.photos?.length
    ? await prepareMachineImagesForAi(params.photos, 2)
    : [];

  const res = await authFetch('/api/ai-assist', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      task: params.task,
      payload: params.payload,
      images: preparedImages.map((img) => ({
        mimeType: img.mimeType,
        data: img.data,
      })),
    }),
  });

  const data = (await res.json().catch(() => ({}))) as {
    text?: string;
    subject?: string;
    modelUsed?: string;
    error?: string;
  };

  if (!res.ok || !data.text) {
    throw new Error(data.error || 'خطا در دریافت پیشنهاد از هوش مصنوعی');
  }

  return {
    text: data.text,
    subject: data.subject,
    modelUsed: data.modelUsed,
  };
}

export async function generateMachineAlbumCaption(params: {
  machine: Machine;
  fields: FieldDefinition[];
  statusLabel?: string;
  settings: AppSettings;
  selectedFieldKeys?: string[];
  includePrice?: boolean;
  includeStatus?: boolean;
  includeContact?: boolean;
  publicLink?: string;
  photos?: MachinePhoto[];
}): Promise<{ text: string; subject?: string; modelUsed?: string }> {
  const {
    machine,
    fields,
    statusLabel,
    settings,
    selectedFieldKeys,
    includePrice = true,
    includeStatus = true,
    includeContact = true,
    publicLink,
    photos,
  } = params;

  const specsSummary: Record<string, unknown> = {};
  fields
    .filter((f) => (selectedFieldKeys ? selectedFieldKeys.includes(f.key) : f.visible))
    .forEach((f) => {
      if (f.key === 'purchasePrice') return;
      if (f.key === 'salePrice' && !includePrice) return;
      const val = machine.specs[f.key];
      if (val === undefined || val === null || val === '') return;
      specsSummary[f.label] =
        f.type === 'price'
          ? formatPrice(Number(val), settings.currency)
          : Array.isArray(val)
          ? val.join('، ')
          : typeof val === 'boolean'
          ? val
            ? 'بله'
            : 'خیر'
          : `${val}${f.unit ? ` ${f.unit}` : ''}`;
    });

  return requestAiAssist({
    task: 'album-caption',
    photos: (photos && photos.length > 0 ? photos : machine.photos).slice(0, 2),
    payload: {
      model: machine.model,
      brand: machine.brand,
      machineType: machine.machineType,
      year: machine.specs.year || undefined,
      status: includeStatus ? statusLabel : undefined,
      specs: specsSummary,
      notes: machine.notes ? machine.notes.slice(0, 250) : undefined,
      companyName: settings.companyName,
      contactPhone: includeContact ? settings.contactPhone : '',
      contactAddress: includeContact ? settings.contactAddress : '',
      publicLink,
      photoCount: (photos && photos.length > 0 ? photos : machine.photos).length,
    },
  });
}
