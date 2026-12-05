import { BaleIncomingMessage, BaleSubscriber, MachinePhoto } from '../types';
import { getAccessToken } from './googleAuth';
import { fetchDriveImageDataUrl } from './driveService';
import { authFetch } from './authService';

export interface BaleBotInfo {
  id: number;
  firstName: string;
  username?: string;
  canJoinGroups?: boolean;
  verifiedAt?: string;
}

export interface BaleStatusResponse {
  configured: boolean;
  tokenMasked: string;
  source: 'server-memory' | 'env' | 'none';
  defaultChatId: string;
  botInfo: BaleBotInfo | null;
  cachedSubscribersCount?: number;
}

export interface BaleTestResponse {
  ok: boolean;
  source: string;
  latencyMs: number;
  botInfo: BaleBotInfo;
}

export interface BaleDiscoveredChat {
  chatId: string;
  label: string;
  username?: string;
  type: string;
  lastText?: string;
}

export interface BaleSendResponse {
  ok: boolean;
  messageId?: number;
  chatId: string;
  latencyMs: number;
  sentAt: string;
  withPhoto: boolean;
  photoCount?: number;
  albumSent?: boolean;
}

export interface BaleBulkSendResultItem {
  chatId: string;
  name: string;
  ok: boolean;
  messageId?: number;
  photoCount?: number;
  albumSent?: boolean;
  error?: string;
}

export interface BaleBulkSendResponse {
  ok: boolean;
  sentCount: number;
  failedCount: number;
  results: BaleBulkSendResultItem[];
  sentAt: string;
}

export interface BaleSyncSubscribersResponse {
  ok: boolean;
  subscribers: BaleSubscriber[];
  incomingMessages?: BaleIncomingMessage[];
  updatesScanned: number;
  activeChatsInUpdates: number;
}

export interface BaleIncomingMessagesResponse {
  ok: boolean;
  subscribers: BaleSubscriber[];
  messages: BaleIncomingMessage[];
  updatesScanned: number;
}

async function resolvePhotoToDataUrl(photo: MachinePhoto): Promise<string | null> {
  if (photo.url && photo.url.startsWith('data:image/')) {
    return photo.url;
  }

  if (photo.driveFileId) {
    const token = getAccessToken();
    if (token) {
      try {
        const driveUrl = await fetchDriveImageDataUrl(token, photo.driveFileId);
        if (driveUrl && driveUrl.startsWith('data:image/')) return driveUrl;
      } catch {
        // Fallback to URL below
      }
    }
  }

  const candidate = photo.url || photo.thumbnailUrl;
  if (!candidate || candidate === '#') return null;

  try {
    const res = await fetch(candidate);
    if (!res.ok) return null;
    const blob = await res.blob();
    return await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
      reader.onerror = () => reject(new Error('read failed'));
      reader.readAsDataURL(blob);
    });
  } catch {
    if (photo.thumbnailUrl && photo.thumbnailUrl !== candidate) {
      try {
        const res = await fetch(photo.thumbnailUrl);
        if (!res.ok) return null;
        const blob = await res.blob();
        return await new Promise<string>((resolve) => {
          const reader = new FileReader();
          reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
          reader.onerror = () => resolve('');
          reader.readAsDataURL(blob);
        });
      } catch {
        return null;
      }
    }
    return null;
  }
}

function resizeDataUrlForBaleAlbum(dataUrl: string, maxDim = 1280): Promise<string | null> {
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
        resolve(dataUrl.startsWith('data:image/') ? dataUrl : null);
        return;
      }
      ctx.drawImage(img, 0, 0, width, height);
      const jpegUrl = canvas.toDataURL('image/jpeg', 0.82);
      resolve(jpegUrl.startsWith('data:image/') ? jpegUrl : null);
    };
    img.onerror = () => resolve(dataUrl.startsWith('data:image/') ? dataUrl : null);
    img.src = dataUrl;
  });
}

export async function prepareMachineAlbumPhotosBase64(
  photos: MachinePhoto[],
  maxPhotos = 20
): Promise<string[]> {
  if (!photos || photos.length === 0) return [];
  const chosen = photos.slice(0, maxPhotos);
  const prepared: string[] = [];

  for (const photo of chosen) {
    const raw = await resolvePhotoToDataUrl(photo);
    if (!raw) continue;
    const resized = await resizeDataUrlForBaleAlbum(raw, 1280);
    if (resized) {
      prepared.push(resized);
    }
  }
  return prepared;
}

async function parseJsonOrThrow<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as T & { error?: string };
  if (!res.ok) {
    throw new Error(data.error || `خطای سرور (${res.status})`);
  }
  return data;
}

export async function getBaleStatus(): Promise<BaleStatusResponse> {
  const res = await authFetch('/api/bale/status');
  return parseJsonOrThrow<BaleStatusResponse>(res);
}

export async function saveBaleConfig(payload: {
  token?: string;
  defaultChatId?: string;
  clearToken?: boolean;
}): Promise<BaleStatusResponse> {
  const res = await authFetch('/api/bale/config', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<BaleStatusResponse>(res);
}

export async function testBaleConnection(): Promise<BaleTestResponse> {
  const res = await authFetch('/api/bale/test-connection', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  return parseJsonOrThrow<BaleTestResponse>(res);
}

export async function fetchBaleRecentChats(): Promise<{ ok: boolean; chats: BaleDiscoveredChat[] }> {
  const res = await authFetch('/api/bale/get-updates', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  return parseJsonOrThrow<{ ok: boolean; chats: BaleDiscoveredChat[] }>(res);
}

export async function syncBaleSubscribersFromBot(): Promise<BaleSyncSubscribersResponse> {
  const res = await authFetch('/api/bale/sync-subscribers', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  return parseJsonOrThrow<BaleSyncSubscribersResponse>(res);
}

export async function fetchBaleIncomingMessages(): Promise<BaleIncomingMessagesResponse> {
  const res = await authFetch('/api/bale/incoming-messages', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
  });
  return parseJsonOrThrow<BaleIncomingMessagesResponse>(res);
}

export interface BaleLiveStreamPayload {
  configured: boolean;
  subscribers: BaleSubscriber[];
  messages: BaleIncomingMessage[];
  syncedAt: string;
}

export function subscribeBaleLiveStream(
  onUpdate: (payload: BaleLiveStreamPayload) => void,
  onError?: () => void
): () => void {
  if (typeof window === 'undefined' || typeof EventSource === 'undefined') {
    return () => undefined;
  }

  const es = new EventSource('/api/bale/stream', { withCredentials: true });

  const handleSync = (evt: MessageEvent<string>) => {
    try {
      const parsed = JSON.parse(evt.data) as BaleLiveStreamPayload;
      if (parsed && typeof parsed === 'object') {
        onUpdate(parsed);
      }
    } catch {
      // Ignore malformed chunk
    }
  };

  es.addEventListener('bale_sync', handleSync as EventListener);
  es.onerror = () => {
    onError?.();
  };

  return () => {
    es.removeEventListener('bale_sync', handleSync as EventListener);
    es.close();
  };
}

export async function requestBaleSubscriberContact(payload: {
  chatId: string;
  promptText?: string;
}): Promise<{ ok: boolean; chatId: string; messageId?: number }> {
  const res = await authFetch('/api/bale/request-contact', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<{ ok: boolean; chatId: string; messageId?: number }>(res);
}

export async function sendBaleMessage(payload: {
  chatId?: string;
  text: string;
  photoBase64?: string;
  photosBase64?: string[];
}): Promise<BaleSendResponse> {
  const res = await authFetch('/api/bale/send-message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<BaleSendResponse>(res);
}

export async function sendBaleBulkMessages(payload: {
  recipients: Array<{ chatId: string; name?: string; phone?: string }>;
  text: string;
  photoBase64?: string;
  photosBase64?: string[];
}): Promise<BaleBulkSendResponse> {
  const res = await authFetch('/api/bale/send-bulk', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
  });
  return parseJsonOrThrow<BaleBulkSendResponse>(res);
}
