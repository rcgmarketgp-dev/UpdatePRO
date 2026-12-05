import { MachinePhoto } from '../types';
import { googleApiFetch } from './googleAuth';
import { getCachedDriveImage, setCachedDriveImage } from './offlineDb';

const DRIVE_API = 'https://www.googleapis.com/drive/v3';
const UPLOAD_API = 'https://www.googleapis.com/upload/drive/v3';

export interface DriveFolderItem {
  id: string;
  name: string;
  parents?: string[];
}

export interface DriveFileItem {
  id: string;
  name: string;
  mimeType: string;
  thumbnailLink?: string;
  webViewLink?: string;
  webContentLink?: string;
  size?: string;
  createdTime?: string;
}

function escapeQueryValue(val: string): string {
  return val.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

export async function findFolderByName(
  token: string,
  name: string,
  parentId?: string
): Promise<DriveFolderItem | null> {
  const parentClause = parentId ? `and '${escapeQueryValue(parentId)}' in parents` : `and 'root' in parents`;
  const q = `mimeType = 'application/vnd.google-apps.folder' and name = '${escapeQueryValue(name)}' and trashed = false ${parentClause}`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,parents)&pageSize=10`;
  const res = await googleApiFetch(url, token);
  if (!res.ok) throw new Error('خطا در جستجوی پوشه گوگل درایو');
  const data = await res.json();
  return data.files && data.files.length > 0 ? data.files[0] : null;
}

export async function createFolder(
  token: string,
  name: string,
  parentId?: string
): Promise<DriveFolderItem> {
  const metadata: Record<string, unknown> = {
    name,
    mimeType: 'application/vnd.google-apps.folder',
  };
  if (parentId) {
    metadata.parents = [parentId];
  }
  const res = await googleApiFetch(`${DRIVE_API}/files?fields=id,name,parents`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(metadata),
  });
  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`خطا در ایجاد پوشه درایو: ${errText}`);
  }
  return (await res.json()) as DriveFolderItem;
}

export async function ensureRootRCGFolder(
  token: string,
  preferredFolderId?: string
): Promise<DriveFolderItem> {
  if (preferredFolderId) {
    const check = await googleApiFetch(
      `${DRIVE_API}/files/${preferredFolderId}?fields=id,name,trashed`,
      token
    );
    if (check.ok) {
      const f = await check.json();
      if (!f.trashed) return { id: f.id, name: f.name };
    }
  }
  const existing = await findFolderByName(token, 'RCGapp');
  if (existing) return existing;
  return createFolder(token, 'RCGapp');
}

export async function ensureMachineFolders(
  token: string,
  rootFolderId: string,
  machineModel: string,
  machineId: string,
  existingFolderIds?: {
    driveFolderId?: string;
    beforeFolderId?: string;
    afterFolderId?: string;
    docsFolderId?: string;
  }
): Promise<{
  driveFolderId: string;
  beforeFolderId: string;
  afterFolderId: string;
  docsFolderId: string;
}> {
  let machineFolderId = existingFolderIds?.driveFolderId;

  if (!machineFolderId) {
    const cleanName = (machineModel || `Machine-${machineId.slice(-4)}`).replace(/[/\\]/g, '-').trim();
    const conflict = await findFolderByName(token, cleanName, rootFolderId);
    const finalName = conflict ? `${cleanName} (${machineId.slice(-4)})` : cleanName;
    const created = await createFolder(token, finalName, rootFolderId);
    machineFolderId = created.id;
  }

  const ensureSub = async (subName: string, knownId?: string) => {
    if (knownId) return knownId;
    const found = await findFolderByName(token, subName, machineFolderId);
    if (found) return found.id;
    const created = await createFolder(token, subName, machineFolderId);
    return created.id;
  };

  const beforeFolderId = await ensureSub('قبل از اورهال', existingFolderIds?.beforeFolderId);
  const afterFolderId = await ensureSub('بعد از اورهال', existingFolderIds?.afterFolderId);
  const docsFolderId = await ensureSub('اسناد و مدارک', existingFolderIds?.docsFolderId);

  return { driveFolderId: machineFolderId, beforeFolderId, afterFolderId, docsFolderId };
}

export async function uploadFileToDrive(
  token: string,
  folderId: string,
  fileBlob: Blob,
  fileName: string,
  mimeType: string
): Promise<DriveFileItem> {
  const metadata = {
    name: fileName,
    parents: [folderId],
  };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('file', fileBlob, fileName);

  const res = await googleApiFetch(
    `${UPLOAD_API}/files?uploadType=multipart&fields=id,name,mimeType,thumbnailLink,webViewLink,webContentLink,size,createdTime`,
    token,
    {
      method: 'POST',
      body: form,
    }
  );

  if (!res.ok) {
    const errText = await res.text();
    throw new Error(`خطا در آپلود به گوگل درایو: ${errText}`);
  }
  return (await res.json()) as DriveFileItem;
}

export async function listFilesInFolder(token: string, folderId: string): Promise<DriveFileItem[]> {
  const q = `'${escapeQueryValue(folderId)}' in parents and trashed = false`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(
    q
  )}&fields=files(id,name,mimeType,thumbnailLink,webViewLink,webContentLink,size,createdTime)&orderBy=createdTime desc&pageSize=100`;
  const res = await googleApiFetch(url, token);
  if (!res.ok) throw new Error('خطا در خواندن فایل‌های پوشه درایو');
  const data = await res.json();
  return (data.files || []) as DriveFileItem[];
}

export async function listMachineDrivePhotos(
  token: string,
  beforeFolderId?: string,
  afterFolderId?: string
): Promise<MachinePhoto[]> {
  const photos: MachinePhoto[] = [];
  const loadCat = async (folderId: string | undefined, category: 'before' | 'after') => {
    if (!folderId) return;
    const files = await listFilesInFolder(token, folderId);
    files
      .filter((f) => f.mimeType.startsWith('image/'))
      .forEach((f, idx) => {
        photos.push({
          id: `drv_${f.id}`,
          driveFileId: f.id,
          url: `https://drive.google.com/uc?export=view&id=${f.id}`,
          thumbnailUrl: f.thumbnailLink || `https://drive.google.com/thumbnail?id=${f.id}&sz=w800`,
          name: f.name,
          category,
          order: idx,
          createdAt: f.createdTime || new Date().toISOString(),
        });
      });
  };
  await Promise.all([loadCat(beforeFolderId, 'before'), loadCat(afterFolderId, 'after')]);
  return photos;
}

export async function trashDriveFile(token: string, fileId: string): Promise<void> {
  const res = await googleApiFetch(`${DRIVE_API}/files/${fileId}`, token, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ trashed: true }),
  });
  if (!res.ok) {
    throw new Error('خطا در انتقال فایل به سطل زباله گوگل درایو');
  }
}

export async function listDriveFolders(token: string, parentId = 'root'): Promise<DriveFolderItem[]> {
  const q = `mimeType = 'application/vnd.google-apps.folder' and '${escapeQueryValue(parentId)}' in parents and trashed = false`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name,parents)&orderBy=name&pageSize=50`;
  const res = await googleApiFetch(url, token);
  if (!res.ok) throw new Error('خطا در دریافت لیست پوشه‌های درایو');
  const data = await res.json();
  return (data.files || []) as DriveFolderItem[];
}

/**
 * Fetches a Drive image via authenticated API and caches as DataURL in IndexedDB
 */
export async function fetchDriveImageDataUrl(token: string, fileId: string): Promise<string | null> {
  const cached = await getCachedDriveImage(fileId);
  if (cached) return cached;
  try {
    const res = await googleApiFetch(`${DRIVE_API}/files/${fileId}?alt=media`, token);
    if (!res.ok) return null;
    const blob = await res.blob();
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(blob);
    });
    await setCachedDriveImage(fileId, dataUrl);
    return dataUrl;
  } catch {
    return null;
  }
}

export interface DirectoryEntryNode {
  id: string;
  name: string;
  path: string;
  subfolders: DirectoryEntryNode[];
  images: {
    id: string;
    driveFileId?: string;
    name: string;
    url: string;
    thumbnailUrl?: string;
    folderPath: string;
    createdAt: string;
  }[];
}

export function extractDriveFolderId(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const folderMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (folderMatch) return folderMatch[1];
  const idParamMatch = trimmed.match(/[?&]id=([a-zA-Z0-9_-]+)/);
  if (idParamMatch) return idParamMatch[1];
  if (/^[a-zA-Z0-9_-]{18,}$/.test(trimmed) && !trimmed.includes('/') && !trimmed.includes('\\')) {
    return trimmed;
  }
  return null;
}

export async function resolveDriveFolderByPathOrUrl(
  token: string,
  pathOrUrl: string,
  fallbackRootId?: string
): Promise<DriveFolderItem | null> {
  const directId = extractDriveFolderId(pathOrUrl);
  if (directId) {
    const res = await googleApiFetch(`${DRIVE_API}/files/${directId}?fields=id,name,mimeType,trashed`, token);
    if (res.ok) {
      const meta = await res.json();
      if (!meta.trashed && meta.mimeType === 'application/vnd.google-apps.folder') {
        return { id: meta.id, name: meta.name };
      }
    }
    return null;
  }

  const segments = pathOrUrl
    .replace(/\\/g, '/')
    .split('/')
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length === 0) return null;

  let parentId: string | undefined = fallbackRootId;
  // If path starts with RCGapp, search from Drive root
  if (segments[0].toLowerCase() === 'rcgapp') {
    parentId = undefined;
  }

  let current: DriveFolderItem | null = null;
  for (const seg of segments) {
    current = await findFolderByName(token, seg, parentId);
    if (!current) return null;
    parentId = current.id;
  }
  return current;
}

export async function listDriveDirectoryTree(
  token: string,
  folderId: string,
  folderName = 'پوشه اصلی',
  currentPath = '',
  depth = 0
): Promise<DirectoryEntryNode> {
  const path = currentPath ? `${currentPath}/${folderName}` : folderName;
  const items = await listFilesInFolder(token, folderId);

  const folderItems = items.filter((i) => i.mimeType === 'application/vnd.google-apps.folder');
  const imageItems = items.filter((i) => i.mimeType.startsWith('image/'));

  const subfolders: DirectoryEntryNode[] =
    depth < 3
      ? await Promise.all(
          folderItems.map((sub) => listDriveDirectoryTree(token, sub.id, sub.name, path, depth + 1))
        )
      : [];

  return {
    id: folderId,
    name: folderName,
    path,
    subfolders,
    images: imageItems.map((img) => ({
      id: `drv_${img.id}`,
      driveFileId: img.id,
      name: img.name,
      url: `https://drive.google.com/uc?export=view&id=${img.id}`,
      thumbnailUrl: img.thumbnailLink || `https://drive.google.com/thumbnail?id=${img.id}&sz=w800`,
      folderPath: path,
      createdAt: img.createdTime || new Date().toISOString(),
    })),
  };
}
