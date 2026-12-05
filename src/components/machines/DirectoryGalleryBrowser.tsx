import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Folder,
  FolderOpen,
  FolderUp,
  FolderSearch,
  Check,
  CheckSquare,
  Eye,
  Star,
  ChevronLeft,
  Image as ImageIcon,
  Save,
  CloudDownload,
  Layers,
  X,
  FolderTree,
  Link2,
  Play,
  Plus,
  RefreshCw,
  RotateCcw,
} from 'lucide-react';
import { Machine, MachinePhoto } from '../../types';
import { useAppStore } from '../../store/useAppStore';
import {
  DirectoryEntryNode,
  DriveFolderItem,
  listDriveDirectoryTree,
  listDriveFolders,
  resolveDriveFolderByPathOrUrl,
} from '../../services/driveService';
import { getAccessToken } from '../../services/googleAuth';
import { compressImageFile } from '../../utils/imageCompression';
import { toPersianDigits } from '../../utils/jalali';
import { DriveImage } from '../common/DriveImage';
import { PhotoLightbox } from './PhotoLightbox';

interface DirectoryGalleryBrowserProps {
  machine: Machine;
  canEdit: boolean;
}

interface GalleryDisplayImage {
  id: string;
  driveFileId?: string;
  name: string;
  url: string;
  thumbnailUrl?: string;
  folderPath: string;
  createdAt: string;
  source: 'machine' | 'drive' | 'local';
  machinePhoto?: MachinePhoto;
}

function countTreeImages(node: DirectoryEntryNode): number {
  return (
    node.images.length +
    node.subfolders.reduce((acc, sub) => acc + countTreeImages(sub), 0)
  );
}

function collectAllImages(node: DirectoryEntryNode): DirectoryEntryNode['images'] {
  return [
    ...node.images,
    ...node.subfolders.flatMap((sub) => collectAllImages(sub)),
  ];
}

function findNodeById(node: DirectoryEntryNode, id: string): DirectoryEntryNode | null {
  if (node.id === id) return node;
  for (const sub of node.subfolders) {
    const found = findNodeById(sub, id);
    if (found) return found;
  }
  return null;
}

function findBreadcrumbTrail(
  node: DirectoryEntryNode,
  targetId: string,
  trail: DirectoryEntryNode[] = []
): DirectoryEntryNode[] | null {
  const nextTrail = [...trail, node];
  if (node.id === targetId) return nextTrail;
  for (const sub of node.subfolders) {
    const res = findBreadcrumbTrail(sub, targetId, nextTrail);
    if (res) return res;
  }
  return null;
}

function buildMachineVirtualTree(machine: Machine): DirectoryEntryNode {
  const rootLabel = machine.photoDirectoryPath?.trim() || machine.model || 'پوشه دستگاه';
  const root: DirectoryEntryNode = {
    id: 'virtual_root',
    name: rootLabel,
    path: rootLabel,
    subfolders: [],
    images: [],
  };

  const folderMap = new Map<string, DirectoryEntryNode>();

  const ensureFolderSegments = (segments: string[]): DirectoryEntryNode => {
    let parent = root;
    let accPath = rootLabel;
    for (const seg of segments) {
      const cleanSeg = seg.trim();
      if (!cleanSeg) continue;
      accPath = `${accPath}/${cleanSeg}`;
      let existing = folderMap.get(accPath);
      if (!existing) {
        existing = {
          id: `vdir_${accPath}`,
          name: cleanSeg,
          path: accPath,
          subfolders: [],
          images: [],
        };
        folderMap.set(accPath, existing);
        parent.subfolders.push(existing);
      }
      parent = existing;
    }
    return parent;
  };

  machine.photos.forEach((p) => {
    const folderSegments = p.folderPath
      ? p.folderPath.replace(/\\/g, '/').split('/').filter(Boolean)
      : [
          p.category === 'before'
            ? 'قبل از اورهال'
            : p.category === 'after'
            ? 'بعد از اورهال'
            : 'سایر تصاویر',
        ];
    const targetNode = ensureFolderSegments(folderSegments);
    targetNode.images.push({
      id: p.id,
      driveFileId: p.driveFileId,
      name: p.name,
      url: p.url,
      thumbnailUrl: p.thumbnailUrl,
      folderPath: targetNode.path,
      createdAt: p.createdAt,
    });
  });

  return root;
}

function buildLocalFilesTree(
  files: File[],
  customAddress?: string
): {
  root: DirectoryEntryNode;
  fileMap: Map<string, File>;
  detectedRootName: string;
} {
  const fileMap = new Map<string, File>();
  const firstRel = files[0]?.webkitRelativePath || '';
  const detectedRootName = firstRel.split('/')[0] || 'پوشه انتخابی';
  const rootDisplay = customAddress?.trim() || detectedRootName;

  const root: DirectoryEntryNode = {
    id: 'local_root',
    name: rootDisplay,
    path: rootDisplay,
    subfolders: [],
    images: [],
  };

  const nodeMap = new Map<string, DirectoryEntryNode>();

  files.forEach((file, idx) => {
    const isImage =
      file.type.startsWith('image/') ||
      /\.(jpe?g|png|webp|gif|bmp)$/i.test(file.name);
    if (!isImage) return;

    const rel = (file.webkitRelativePath || file.name).replace(/\\/g, '/');
    const parts = rel.split('/').filter(Boolean);
    // Drop top-level folder name if webkitRelativePath includes it, and drop filename at end
    const folderSegments = parts.length > 2 ? parts.slice(1, -1) : [];

    let parent = root;
    let accPath = rootDisplay;
    for (const seg of folderSegments) {
      accPath = `${accPath}/${seg}`;
      let sub = nodeMap.get(accPath);
      if (!sub) {
        sub = {
          id: `local_dir_${accPath}`,
          name: seg,
          path: accPath,
          subfolders: [],
          images: [],
        };
        nodeMap.set(accPath, sub);
        parent.subfolders.push(sub);
      }
      parent = sub;
    }

    const id = `local_file_${idx}_${file.name}_${file.size}`;
    const objectUrl = URL.createObjectURL(file);
    fileMap.set(id, file);
    parent.images.push({
      id,
      name: file.name,
      url: objectUrl,
      thumbnailUrl: objectUrl,
      folderPath: folderSegments.join('/'),
      createdAt: new Date(file.lastModified || Date.now()).toISOString(),
    });
  });

  return { root, fileMap, detectedRootName };
}

export const DirectoryGalleryBrowser: React.FC<DirectoryGalleryBrowserProps> = ({
  machine,
  canEdit,
}) => {
  const { settings, updateMachine, uploadMachinePhoto, setActivePage, addToast } = useAppStore();

  const [pathInput, setPathInput] = useState(machine.photoDirectoryPath || '');
  const [driveTree, setDriveTree] = useState<DirectoryEntryNode | null>(null);
  const [localTree, setLocalTree] = useState<DirectoryEntryNode | null>(null);
  const [localFileMap, setLocalFileMap] = useState<Map<string, File>>(new Map());
  const [currentFolderId, setCurrentFolderId] = useState<string>('virtual_root');
  const [showRecursive, setShowRecursive] = useState(false);
  const [loadingDrive, setLoadingDrive] = useState(false);
  const [importingBusy, setImportingBusy] = useState(false);
  const [lightboxState, setLightboxState] = useState<{
    photos: MachinePhoto[];
    index: number;
  } | null>(null);
  const [pendingExternalIds, setPendingExternalIds] = useState<string[]>([]);

  // Visual Google Drive Folder Picker state
  const [drivePickerOpen, setDrivePickerOpen] = useState(false);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerFolders, setPickerFolders] = useState<DriveFolderItem[]>([]);
  const [pickerTrail, setPickerTrail] = useState<{ id: string; name: string }[]>([]);

  const localDirInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    setPathInput(machine.photoDirectoryPath || '');
    setDriveTree(null);
    setLocalTree(null);
    setLocalFileMap(new Map());
    setCurrentFolderId('virtual_root');
    setPendingExternalIds([]);
    setDrivePickerOpen(false);
  }, [machine.id]);

  const virtualTree = useMemo(() => buildMachineVirtualTree(machine), [machine]);

  const activeSource: 'drive' | 'local' | 'machine' = driveTree
    ? 'drive'
    : localTree
    ? 'local'
    : 'machine';
  const activeRoot = driveTree || localTree || virtualTree;

  const currentNode = useMemo(() => {
    return findNodeById(activeRoot, currentFolderId) || activeRoot;
  }, [activeRoot, currentFolderId]);

  const breadcrumbs = useMemo(() => {
    return findBreadcrumbTrail(activeRoot, currentNode.id) || [activeRoot];
  }, [activeRoot, currentNode.id]);

  const previewIds = useMemo(
    () => machine.previewPhotoIds || (machine.coverPhotoId ? [machine.coverPhotoId] : []),
    [machine.previewPhotoIds, machine.coverPhotoId]
  );

  const previewPhotos = useMemo(() => {
    return previewIds
      .map((id) => machine.photos.find((p) => p.id === id))
      .filter((p): p is MachinePhoto => Boolean(p));
  }, [previewIds, machine.photos]);

  const displayedImages: GalleryDisplayImage[] = useMemo(() => {
    const rawImages = showRecursive ? collectAllImages(currentNode) : currentNode.images;
    return rawImages.map((img) => {
      const matchedMachinePhoto = machine.photos.find(
        (mp) =>
          mp.id === img.id ||
          (img.driveFileId && mp.driveFileId === img.driveFileId)
      );
      return {
        ...img,
        source: activeSource,
        machinePhoto: matchedMachinePhoto,
      };
    });
  }, [currentNode, showRecursive, machine.photos, activeSource]);

  const handleSaveDirectoryPath = async () => {
    const cleaned = pathInput.trim();
    await updateMachine(
      machine.id,
      { photoDirectoryPath: cleaned },
      cleaned ? `ثبت آدرس دایرکتوری عکس‌ها: ${cleaned}` : 'حذف آدرس دایرکتوری'
    );
    addToast('آدرس دایرکتوری عکس‌های دستگاه ذخیره شد.', 'success');
  };

  const loadDrivePickerLevel = async (folderId: string, folderName: string, resetTrail = false) => {
    const token = getAccessToken();
    if (!token) {
      addToast(
        'برای مرور پوشه‌های گوگل درایو، ابتدا از نوار بالا وارد حساب گوگل شوید.',
        'warning'
      );
      return;
    }
    setPickerLoading(true);
    setDrivePickerOpen(true);
    try {
      const subfolders = await listDriveFolders(token, folderId);
      setPickerFolders(subfolders);
      setPickerTrail((prev) => {
        if (resetTrail) return [{ id: folderId, name: folderName }];
        const existingIdx = prev.findIndex((x) => x.id === folderId);
        if (existingIdx >= 0) return prev.slice(0, existingIdx + 1);
        return [...prev, { id: folderId, name: folderName }];
      });
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در دریافت پوشه‌های گوگل درایو', 'error');
    } finally {
      setPickerLoading(false);
    }
  };

  const handleConnectPickedDriveFolder = async (folderId: string, folderName: string) => {
    const token = getAccessToken();
    if (!token) {
      addToast('برای اتصال به پوشه درایو ابتدا وارد حساب گوگل شوید.', 'warning');
      return;
    }
    setLoadingDrive(true);
    try {
      const fullPath =
        pickerTrail.length > 0
          ? [...pickerTrail.map((t) => t.name), ...(pickerTrail[pickerTrail.length - 1]?.id === folderId ? [] : [folderName])].join('/')
          : folderName;
      const tree = await listDriveDirectoryTree(token, folderId, folderName);
      setLocalTree(null);
      setDriveTree(tree);
      setCurrentFolderId(tree.id);
      setPendingExternalIds([]);
      setDrivePickerOpen(false);
      setPathInput(fullPath);
      await updateMachine(
        machine.id,
        {
          photoDirectoryPath: fullPath,
          photoDirectoryDriveId: folderId,
        },
        `اتصال پوشه گوگل درایو: ${fullPath}`
      );
      addToast(
        `پوشه «${folderName}» با ${toPersianDigits(countTreeImages(tree))} تصویر به دستگاه متصل شد.`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در اتصال پوشه گوگل درایو', 'error');
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleLoadFromDrive = async () => {
    const queryPath = pathInput.trim() || machine.photoDirectoryDriveId || machine.driveFolderId;
    if (!queryPath) {
      await loadDrivePickerLevel(
        settings.driveRootFolderId || 'root',
        settings.driveRootFolderName || 'گوگل درایو من',
        true
      );
      return;
    }

    const token = getAccessToken();
    if (!token) {
      addToast(
        'برای خواندن مستقیم پوشه‌های گوگل درایو، ابتدا وارد حساب گوگل شوید یا از دکمه «انتخاب پوشه از سیستم» استفاده کنید.',
        'warning'
      );
      return;
    }

    setLoadingDrive(true);
    try {
      const folder = await resolveDriveFolderByPathOrUrl(
        token,
        queryPath,
        settings.driveRootFolderId
      );
      if (!folder) {
        addToast('پوشه‌ای با این آدرس یا لینک در گوگل درایو یافت نشد.', 'error');
        return;
      }
      const tree = await listDriveDirectoryTree(token, folder.id, folder.name);
      setLocalTree(null);
      setDriveTree(tree);
      setCurrentFolderId(tree.id);
      setPendingExternalIds([]);
      await updateMachine(machine.id, {
        photoDirectoryPath: pathInput.trim() || folder.name,
        photoDirectoryDriveId: folder.id,
      });
      addToast(
        `دایرکتوری «${folder.name}» با ${toPersianDigits(countTreeImages(tree))} تصویر بارگذاری شد.`,
        'success'
      );
    } catch (err) {
      addToast(err instanceof Error ? err.message : 'خطا در خواندن دایرکتوری گوگل درایو', 'error');
    } finally {
      setLoadingDrive(false);
    }
  };

  const handleLocalDirPicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = Array.from(e.target.files || []);
    if (files.length === 0) return;
    const { root, fileMap, detectedRootName } = buildLocalFilesTree(files, pathInput);
    if (countTreeImages(root) === 0) {
      addToast('هیچ فایل تصویری در پوشه و زیرپوشه‌های انتخاب‌شده یافت نشد.', 'warning');
      e.target.value = '';
      return;
    }

    setDriveTree(null);
    setLocalTree(root);
    setLocalFileMap(fileMap);
    setCurrentFolderId(root.id);
    setPendingExternalIds([]);

    if (!pathInput.trim()) {
      setPathInput(detectedRootName);
      if (canEdit) {
        await updateMachine(machine.id, { photoDirectoryPath: detectedRootName });
      }
    }

    addToast(
      `${toPersianDigits(countTreeImages(root))} تصویر در ${toPersianDigits(
        root.subfolders.length
      )} زیرپوشه شناسایی شد.`,
      'success'
    );
    e.target.value = '';
  };

  const toggleMachinePreviewPhoto = async (photoId: string) => {
    if (!canEdit) return;
    const current = [...previewIds];
    const exists = current.includes(photoId);
    const next = exists ? current.filter((id) => id !== photoId) : [...current, photoId];
    await updateMachine(machine.id, {
      previewPhotoIds: next,
      coverPhotoId: next[0] || machine.coverPhotoId,
    });
  };

  const handleToggleImageCardPreview = async (img: GalleryDisplayImage) => {
    if (!canEdit) return;
    if (img.machinePhoto) {
      await toggleMachinePreviewPhoto(img.machinePhoto.id);
      return;
    }

    // External image (Drive or Local): import immediately and add to card preview
    if (activeSource === 'drive') {
      const newPhoto: MachinePhoto = {
        id: img.id,
        driveFileId: img.driveFileId,
        url: img.url,
        thumbnailUrl: img.thumbnailUrl,
        name: img.name,
        category: img.folderPath.includes('قبل') ? 'before' : img.folderPath.includes('بعد') ? 'after' : 'other',
        folderPath: img.folderPath,
        order: machine.photos.length,
        createdAt: img.createdAt,
      };
      const nextPhotos = [...machine.photos, newPhoto];
      const nextPreview = Array.from(new Set([...previewIds, newPhoto.id]));
      await updateMachine(
        machine.id,
        {
          photos: nextPhotos,
          previewPhotoIds: nextPreview,
          coverPhotoId: machine.coverPhotoId || newPhoto.id,
        },
        'افزودن تصویر از دایرکتوری درایو به پیش‌نمایش کارت'
      );
      addToast(`تصویر «${img.name}» به گالری و پیش‌نمایش کارت اضافه شد.`, 'success');
      return;
    }

    if (activeSource === 'local') {
      const file = localFileMap.get(img.id);
      if (!file) return;
      setImportingBusy(true);
      try {
        const compressed = await compressImageFile(file);
        const category: 'before' | 'after' | 'other' = img.folderPath.includes('قبل')
          ? 'before'
          : img.folderPath.includes('بعد')
          ? 'after'
          : 'other';

        const beforeCount = useAppStore
          .getState()
          .machines.find((m) => m.id === machine.id)?.photos.length || 0;

        await uploadMachinePhoto(
          machine.id,
          compressed.blob,
          compressed.dataUrl,
          file.name.replace(/\.[^.]+$/, '.jpg'),
          category
        );

        const updatedMachine = useAppStore
          .getState()
          .machines.find((m) => m.id === machine.id);
        const addedPhoto =
          updatedMachine && updatedMachine.photos.length > beforeCount
            ? updatedMachine.photos[updatedMachine.photos.length - 1]
            : undefined;
        if (addedPhoto) {
          const updatedPhotos = updatedMachine!.photos.map((p) =>
            p.id === addedPhoto.id ? { ...p, folderPath: img.folderPath } : p
          );
          const nextPreview = Array.from(new Set([...previewIds, addedPhoto.id]));
          await updateMachine(machine.id, {
            photos: updatedPhotos,
            previewPhotoIds: nextPreview,
            coverPhotoId: machine.coverPhotoId || addedPhoto.id,
          });
        }
      } finally {
        setImportingBusy(false);
      }
    }
  };

  const handleBatchImportExternal = async () => {
    if (!canEdit || pendingExternalIds.length === 0) return;
    setImportingBusy(true);
    try {
      const allImgs = collectAllImages(activeRoot);
      const targets = allImgs.filter((i) => pendingExternalIds.includes(i.id));
      const newPreviewIds = [...previewIds];

      if (activeSource === 'drive') {
        const additions: MachinePhoto[] = [];
        targets.forEach((img, i) => {
          const exists = machine.photos.find(
            (p) => p.id === img.id || (img.driveFileId && p.driveFileId === img.driveFileId)
          );
          if (exists) {
            if (!newPreviewIds.includes(exists.id)) newPreviewIds.push(exists.id);
            return;
          }
          const created: MachinePhoto = {
            id: img.id,
            driveFileId: img.driveFileId,
            url: img.url,
            thumbnailUrl: img.thumbnailUrl,
            name: img.name,
            category: img.folderPath.includes('قبل')
              ? 'before'
              : img.folderPath.includes('بعد')
              ? 'after'
              : 'other',
            folderPath: img.folderPath,
            order: machine.photos.length + i,
            createdAt: img.createdAt,
          };
          additions.push(created);
          newPreviewIds.push(created.id);
        });
        await updateMachine(
          machine.id,
          {
            photos: [...machine.photos, ...additions],
            previewPhotoIds: Array.from(new Set(newPreviewIds)),
            coverPhotoId: machine.coverPhotoId || additions[0]?.id,
          },
          'ثبت دسته‌ای تصاویر دایرکتوری'
        );
      } else if (activeSource === 'local') {
        for (const img of targets) {
          const file = localFileMap.get(img.id);
          if (!file) continue;
          const compressed = await compressImageFile(file);
          const category: 'before' | 'after' | 'other' = img.folderPath.includes('قبل')
            ? 'before'
            : img.folderPath.includes('بعد')
            ? 'after'
            : 'other';
          await uploadMachinePhoto(
            machine.id,
            compressed.blob,
            compressed.dataUrl,
            file.name.replace(/\.[^.]+$/, '.jpg'),
            category
          );
          const latest = useAppStore
            .getState()
            .machines.find((m) => m.id === machine.id);
          const lastPhoto = latest?.photos[latest.photos.length - 1];
          if (lastPhoto) {
            newPreviewIds.push(lastPhoto.id);
            await updateMachine(machine.id, {
              photos: latest!.photos.map((p) =>
                p.id === lastPhoto.id ? { ...p, folderPath: img.folderPath } : p
              ),
            });
          }
        }
        await updateMachine(machine.id, {
          previewPhotoIds: Array.from(new Set(newPreviewIds)),
          coverPhotoId: machine.coverPhotoId || newPreviewIds[0],
        });
      }

      setPendingExternalIds([]);
      addToast(`${toPersianDigits(targets.length)} تصویر در گالری و پیش‌نمایش کارت ثبت شد.`, 'success');
    } finally {
      setImportingBusy(false);
    }
  };

  const openPreviewAt = (index: number) => {
    const asMachinePhotos: MachinePhoto[] = displayedImages.map((img, i) => ({
      id: img.id,
      driveFileId: img.driveFileId,
      url: img.url,
      thumbnailUrl: img.thumbnailUrl,
      name: img.name,
      folderPath: img.folderPath,
      category: img.machinePhoto?.category || 'other',
      order: i,
      createdAt: img.createdAt,
    }));
    setLightboxState({ photos: asMachinePhotos, index });
  };

  return (
    <div className="space-y-4">
      {/* Directory Path Bar */}
      <div className="rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-xs font-bold text-slate-900 dark:text-white flex items-center gap-1.5">
              <FolderOpen className="w-4 h-4 text-[var(--rcg-accent)]" />
              <span>آدرس دایرکتوری پوشه عکس‌های دستگاه</span>
            </h3>
            <p className="text-[11px] text-slate-500 mt-0.5">
              مسیر سیستم، لینک پوشه گوگل درایو یا مسیر داخل RCGapp را وارد کنید یا پوشه را مستقیماً از سیستم انتخاب نمایید.
            </p>
          </div>
          {(driveTree || localTree) && (
            <button
              type="button"
              onClick={() => {
                setDriveTree(null);
                setLocalTree(null);
                setCurrentFolderId('virtual_root');
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300 hover:text-[var(--rcg-accent)] whitespace-nowrap"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              <span>بازگشت به پوشه ذخیره شده</span>
            </button>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <input
            dir="ltr"
            type="text"
            disabled={!canEdit}
            value={pathInput}
            onChange={(e) => setPathInput(e.target.value)}
            placeholder="D:\RCG-Photos\Homag-KL78  یا  https://drive.google.com/drive/folders/..."
            className="flex-1 w-full sm:w-auto min-w-0 sm:min-w-[240px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-mono text-left focus:outline-none focus:ring-2 focus:ring-[var(--rcg-accent)]"
          />

          {canEdit && (
            <button
              type="button"
              onClick={handleSaveDirectoryPath}
              className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <Save className="w-3.5 h-3.5 text-emerald-500" />
              <span>ذخیره مسیر</span>
            </button>
          )}

          <button
            type="button"
            disabled={pickerLoading}
            onClick={() =>
              loadDrivePickerLevel(
                settings.driveRootFolderId || 'root',
                settings.driveRootFolderName || 'گوگل درایو من',
                true
              )
            }
            className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap"
          >
            <FolderTree className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
            <span>مرور پوشه‌های درایو</span>
          </button>

          <button
            type="button"
            disabled={loadingDrive}
            onClick={handleLoadFromDrive}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-primary)] text-white px-3 py-2 text-xs font-bold hover:opacity-95 disabled:opacity-60 whitespace-nowrap"
          >
            <CloudDownload className={`w-3.5 h-3.5 ${loadingDrive ? 'animate-pulse' : ''}`} />
            <span>{loadingDrive ? 'در حال خواندن...' : 'بارگذاری از درایو'}</span>
          </button>

          <button
            type="button"
            onClick={() => localDirInputRef.current?.click()}
            className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-[var(--rcg-accent)] text-white px-3 py-2 text-xs font-bold hover:bg-[var(--rcg-accent-hover)] whitespace-nowrap"
          >
            <FolderSearch className="w-3.5 h-3.5" />
            <span>انتخاب پوشه از سیستم</span>
          </button>

          <input
            ref={localDirInputRef}
            type="file"
            multiple
            {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
            onChange={handleLocalDirPicked}
            className="hidden"
          />
        </div>

        {/* Visual Google Drive Folder Picker Panel */}
        {drivePickerOpen && (
          <div className="mt-2 rounded-xl border border-blue-200 dark:border-blue-900 bg-white dark:bg-slate-900 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <div className="flex flex-wrap items-center gap-1 text-xs">
                <button
                  type="button"
                  onClick={() => loadDrivePickerLevel('root', 'ریشه گوگل درایو', true)}
                  className="px-2 py-1 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 font-semibold"
                >
                  ریشه گوگل درایو
                </button>
                {pickerTrail.map((crumb, idx) => (
                  <React.Fragment key={crumb.id}>
                    <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />
                    <button
                      type="button"
                      onClick={() => loadDrivePickerLevel(crumb.id, crumb.name)}
                      className={`px-2 py-1 rounded-lg text-xs ${
                        idx === pickerTrail.length - 1
                          ? 'bg-[var(--rcg-primary)] text-white font-bold'
                          : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                      }`}
                    >
                      {crumb.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>

              <div className="flex items-center gap-2">
                {pickerTrail.length > 0 && canEdit && (
                  <button
                    type="button"
                    disabled={loadingDrive}
                    onClick={() => {
                      const current = pickerTrail[pickerTrail.length - 1];
                      handleConnectPickedDriveFolder(current.id, current.name);
                    }}
                    className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white px-3 py-1.5 text-xs font-bold disabled:opacity-60 whitespace-nowrap"
                  >
                    <Link2 className="w-3.5 h-3.5" />
                    <span>اتصال پوشه فعلی</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setDrivePickerOpen(false)}
                  className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800"
                  title="بستن مرورگر درایو"
                  aria-label="بستن مرورگر درایو"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {pickerLoading ? (
              <div className="py-6 text-center text-xs text-slate-500 flex items-center justify-center gap-2">
                <RefreshCw className="w-4 h-4 animate-spin text-[var(--rcg-accent)]" />
                <span>در حال دریافت پوشه‌های گوگل درایو...</span>
              </div>
            ) : pickerFolders.length === 0 ? (
              <div className="py-5 text-center text-xs text-slate-400">
                زیرپوشه‌ای در این سطح وجود ندارد. می‌توانید همین پوشه را متصل کنید یا به سطح بالاتر برگردید.
              </div>
            ) : (
              <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-2">
                {pickerFolders.map((folder) => (
                  <div
                    key={folder.id}
                    className="flex items-center justify-between gap-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 p-2.5"
                  >
                    <button
                      type="button"
                      onClick={() => loadDrivePickerLevel(folder.id, folder.name)}
                      className="flex items-center gap-2 min-w-0 flex-1 text-right hover:text-[var(--rcg-accent)]"
                    >
                      <Folder className="w-5 h-5 text-amber-500 shrink-0 fill-amber-400/20" />
                      <span className="text-xs font-bold truncate">{folder.name}</span>
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        disabled={loadingDrive}
                        onClick={() => handleConnectPickedDriveFolder(folder.id, folder.name)}
                        className="shrink-0 inline-flex items-center justify-center gap-1 rounded-lg bg-[var(--rcg-primary)] text-white px-2.5 py-1 text-[11px] font-semibold hover:opacity-90 disabled:opacity-60 whitespace-nowrap"
                      >
                        <Link2 className="w-3 h-3" />
                        <span>اتصال</span>
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </div>

      {/* Selected Card Preview Summary Strip */}
      <div className="rounded-xl border border-blue-200/80 dark:border-blue-900/60 bg-blue-50/50 dark:bg-blue-950/20 p-3 space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-xs">
            <Layers className="w-4 h-4 text-[var(--rcg-accent)] shrink-0" />
            <span className="font-bold text-slate-800 dark:text-slate-100">
              عکس‌های منتخب اسلایدشو متحرک کارت دستگاه ({toPersianDigits(previewPhotos.length)} مورد):
            </span>
            {previewPhotos.length === 0 && (
              <span className="text-slate-500">
                از گالری زیر چند تصویر انتخاب کنید تا به صورت خودکار روی کارت دستگاه نمایش داده شوند.
              </span>
            )}
          </div>

          <button
            type="button"
            onClick={() => setActivePage('machines')}
            className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 hover:border-[var(--rcg-accent)] whitespace-nowrap"
          >
            <Play className="w-3.5 h-3.5 text-[var(--rcg-accent)]" />
            <span>مشاهده کارت در کاتالوگ</span>
          </button>
        </div>

        {previewPhotos.length > 0 && (
          <div className="flex flex-wrap items-center gap-2">
            {previewPhotos.map((p, idx) => (
              <div
                key={p.id}
                className="relative group w-12 h-9 rounded-lg overflow-hidden border-2 border-[var(--rcg-accent)] bg-white dark:bg-slate-900"
                title={p.name}
              >
                <DriveImage
                  src={p.url}
                  thumbnailUrl={p.thumbnailUrl}
                  driveFileId={p.driveFileId}
                  alt={p.name}
                  className="w-full h-full object-cover"
                />
                <span className="absolute bottom-0 right-0 bg-black/70 text-white text-[9px] px-1">
                  {toPersianDigits(idx + 1)}
                </span>
                {canEdit && (
                  <button
                    type="button"
                    onClick={() => toggleMachinePreviewPhoto(p.id)}
                    className="absolute top-0 left-0 bg-rose-600 text-white p-0.5 opacity-0 group-hover:opacity-100 transition-opacity"
                    title="حذف از پیش‌نمایش کارت"
                  >
                    <X className="w-2.5 h-2.5" />
                  </button>
                )}
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Directory Breadcrumbs & Explorer Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-slate-100 dark:border-slate-800">
        <nav className="flex flex-wrap items-center gap-1 text-xs">
          {breadcrumbs.map((crumb, idx) => {
            const isLast = idx === breadcrumbs.length - 1;
            return (
              <React.Fragment key={crumb.id}>
                {idx > 0 && <ChevronLeft className="w-3.5 h-3.5 text-slate-400" />}
                <button
                  type="button"
                  onClick={() => setCurrentFolderId(crumb.id)}
                  className={`px-2 py-1 rounded-lg transition-colors ${
                    isLast
                      ? 'bg-[var(--rcg-primary)] text-white font-bold'
                      : 'text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {crumb.name}
                </button>
              </React.Fragment>
            );
          })}
        </nav>

        <div className="flex flex-wrap items-center gap-2">
          {breadcrumbs.length > 1 && (
            <button
              type="button"
              onClick={() => setCurrentFolderId(breadcrumbs[breadcrumbs.length - 2].id)}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:bg-slate-50 dark:hover:bg-slate-800 whitespace-nowrap"
            >
              <FolderUp className="w-3.5 h-3.5" />
              <span>پوشه بالاتر</span>
            </button>
          )}

          <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-300 cursor-pointer select-none">
            <input
              type="checkbox"
              checked={showRecursive}
              onChange={(e) => setShowRecursive(e.target.checked)}
              className="accent-[var(--rcg-accent)] rounded"
            />
            <span>نمایش همه فایل‌های زیرپوشه‌ها</span>
          </label>

          {canEdit && displayedImages.length > 0 && (
            <button
              type="button"
              disabled={importingBusy}
              onClick={async () => {
                if (activeSource === 'machine') {
                  const ids = displayedImages
                    .map((i) => i.machinePhoto?.id)
                    .filter((x): x is string => Boolean(x));
                  const next = Array.from(new Set([...previewIds, ...ids]));
                  await updateMachine(machine.id, {
                    previewPhotoIds: next,
                    coverPhotoId: machine.coverPhotoId || next[0],
                  });
                  addToast(`${toPersianDigits(ids.length)} تصویر پوشه برای اسلایدشو کارت انتخاب شد.`, 'success');
                } else {
                  setPendingExternalIds(displayedImages.map((i) => i.id));
                }
              }}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-700 px-2.5 py-1.5 text-xs font-semibold hover:border-[var(--rcg-accent)] hover:text-[var(--rcg-accent)] whitespace-nowrap"
            >
              <CheckSquare className="w-3.5 h-3.5" />
              <span>انتخاب همه تصاویر پوشه</span>
            </button>
          )}

          {pendingExternalIds.length > 0 && canEdit && (
            <button
              type="button"
              disabled={importingBusy}
              onClick={handleBatchImportExternal}
              className="inline-flex items-center justify-center gap-1.5 rounded-lg bg-emerald-600 text-white px-3 py-1.5 text-xs font-bold hover:bg-emerald-700 disabled:opacity-60 whitespace-nowrap"
            >
              <Check className="w-3.5 h-3.5" />
              <span>
                {importingBusy
                  ? 'در حال ثبت...'
                  : `ثبت در گالری و اسلایدشو (${toPersianDigits(pendingExternalIds.length)})`}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Subfolders Grid */}
      {currentNode.subfolders.length > 0 && (
        <div>
          <div className="text-[11px] font-bold text-slate-500 mb-2">
            پوشه‌ها ({toPersianDigits(currentNode.subfolders.length)})
          </div>
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-2.5">
            {currentNode.subfolders.map((sub) => {
              const totalImgs = countTreeImages(sub);
              return (
                <button
                  key={sub.id}
                  type="button"
                  onClick={() => setCurrentFolderId(sub.id)}
                  className="flex items-center gap-2.5 p-3 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/60 hover:border-[var(--rcg-accent)] hover:bg-blue-50/40 dark:hover:bg-blue-950/20 text-right transition-colors"
                >
                  <Folder className="w-7 h-7 text-amber-500 shrink-0 fill-amber-400/20" />
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-bold text-slate-800 dark:text-slate-100 truncate">
                      {sub.name}
                    </div>
                    <div className="text-[10px] text-slate-400 font-mono-num mt-0.5">
                      {toPersianDigits(totalImgs)} تصویر
                      {sub.subfolders.length > 0
                        ? ` · ${toPersianDigits(sub.subfolders.length)} پوشه`
                        : ''}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {/* Images inside current folder */}
      <div>
        <div className="text-[11px] font-bold text-slate-500 mb-2 flex items-center justify-between">
          <span>فایل‌های تصویری ({toPersianDigits(displayedImages.length)})</span>
          {importingBusy && <span className="text-[var(--rcg-accent)]">در حال پردازش و آپلود تصویر...</span>}
        </div>

        {displayedImages.length === 0 ? (
          <div className="py-10 rounded-xl border-2 border-dashed border-slate-200 dark:border-slate-800 text-center text-xs text-slate-400">
            <ImageIcon className="w-7 h-7 mx-auto mb-2 opacity-50" />
            <p>در این سطح فایلی وجود ندارد. یکی از پوشه‌های بالا را باز کنید یا پوشه‌ای انتخاب نمایید.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-3">
            {displayedImages.map((img, idx) => {
              const isCardPreview = img.machinePhoto
                ? previewIds.includes(img.machinePhoto.id)
                : pendingExternalIds.includes(img.id);
              const isCover = img.machinePhoto && machine.coverPhotoId === img.machinePhoto.id;

              return (
                <div
                  key={img.id}
                  className={`group relative rounded-xl overflow-hidden border transition-all bg-slate-100 dark:bg-slate-800 ${
                    isCardPreview
                      ? 'border-[var(--rcg-accent)] ring-2 ring-[var(--rcg-accent)]/30'
                      : 'border-slate-200 dark:border-slate-700'
                  }`}
                >
                  <div className="aspect-[4/3] relative overflow-hidden">
                    <button
                      type="button"
                      onClick={() => openPreviewAt(idx)}
                      className="w-full h-full block"
                      title="پیش‌نمایش بزرگ تصویر"
                    >
                      <DriveImage
                        src={img.url}
                        thumbnailUrl={img.thumbnailUrl}
                        driveFileId={img.driveFileId}
                        alt={img.name}
                        className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-200"
                      />
                    </button>

                    {/* Top quick actions */}
                    <div className="absolute top-1.5 right-1.5 left-1.5 flex items-center justify-between gap-1">
                      {canEdit && (
                        <button
                          type="button"
                          disabled={importingBusy}
                          onClick={() => {
                            if (img.machinePhoto || activeSource === 'machine') {
                              handleToggleImageCardPreview(img);
                            } else {
                              setPendingExternalIds((prev) =>
                                prev.includes(img.id)
                                  ? prev.filter((x) => x !== img.id)
                                  : [...prev, img.id]
                              );
                            }
                          }}
                          className={`inline-flex items-center justify-center p-1.5 rounded-lg shadow-sm transition-colors ${
                            isCardPreview
                              ? 'bg-[var(--rcg-accent)] text-white'
                              : 'bg-black/65 text-white hover:bg-[var(--rcg-accent)]'
                          }`}
                          title={isCardPreview ? 'انتخاب‌شده برای پیش‌نمایش کارت' : 'انتخاب برای پیش‌نمایش کارت دستگاه'}
                          aria-label={isCardPreview ? 'حذف از پیش‌نمایش کارت' : 'انتخاب برای پیش‌نمایش کارت'}
                        >
                          <Check className="w-3.5 h-3.5" />
                        </button>
                      )}

                      <div className="flex items-center gap-1">
                        {img.machinePhoto && canEdit && (
                          <button
                            type="button"
                            onClick={() =>
                              updateMachine(machine.id, { coverPhotoId: img.machinePhoto!.id })
                            }
                            className={`p-1 rounded-lg ${
                              isCover ? 'bg-amber-500 text-white' : 'bg-black/60 text-white hover:bg-amber-500'
                            }`}
                            title="تنظیم به عنوان کاور اصلی"
                            aria-label="تنظیم به عنوان کاور اصلی"
                          >
                            <Star className="w-3 h-3" />
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() => openPreviewAt(idx)}
                          className="p-1 rounded-lg bg-black/60 text-white hover:bg-black/85"
                          title="پیش‌نمایش"
                          aria-label="پیش‌نمایش"
                        >
                          <Eye className="w-3 h-3" />
                        </button>
                      </div>
                    </div>
                  </div>

                  <div className="px-2.5 py-1.5 bg-white dark:bg-slate-900 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-1">
                    <span className="text-[11px] font-medium text-slate-700 dark:text-slate-200 truncate">
                      {img.name}
                    </span>
                    {!img.machinePhoto && (
                      <button
                        type="button"
                        disabled={importingBusy || !canEdit}
                        onClick={() => handleToggleImageCardPreview(img)}
                        className="inline-flex items-center justify-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold text-[var(--rcg-accent)] hover:bg-blue-50 dark:hover:bg-blue-950/30 shrink-0 disabled:opacity-50 whitespace-nowrap"
                      >
                        <Plus className="w-3 h-3" />
                        <span>افزودن</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {lightboxState && (
        <PhotoLightbox
          photos={lightboxState.photos}
          initialIndex={lightboxState.index}
          onClose={() => setLightboxState(null)}
        />
      )}
    </div>
  );
};
