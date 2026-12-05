import { BackupPayload } from '../types';
import { ensureRootRCGFolder, findFolderByName, createFolder, uploadFileToDrive } from './driveService';

export function buildBackupPayload(data: Omit<BackupPayload, 'version' | 'exportedAt' | 'app'>): BackupPayload {
  return {
    version: 1,
    exportedAt: new Date().toISOString(),
    app: 'RCG Machine Manager',
    ...data,
  };
}

export function downloadBackupFile(payload: BackupPayload): void {
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `RCG-Backup-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  URL.revokeObjectURL(url);
}

export async function saveBackupToDriveFolder(
  token: string,
  rootFolderId: string | undefined,
  payload: BackupPayload
): Promise<{ fileId: string; fileName: string }> {
  const root = await ensureRootRCGFolder(token, rootFolderId);
  let backupsFolder = await findFolderByName(token, 'Backups', root.id);
  if (!backupsFolder) {
    backupsFolder = await createFolder(token, 'Backups', root.id);
  }
  const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(0, 16);
  const fileName = `RCG-Backup-${stamp}.json`;
  const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
  const uploaded = await uploadFileToDrive(token, backupsFolder.id, blob, fileName, 'application/json');
  return { fileId: uploaded.id, fileName: uploaded.name };
}

export interface BackupDiffSummary {
  newMachinesCount: number;
  updatedMachinesCount: number;
  unchangedMachinesCount: number;
  fieldsCount: number;
  customersCount: number;
  remindersCount: number;
  exportedAt: string;
}

export function analyzeBackupDiff(
  backup: BackupPayload,
  existingMachineIds: string[]
): BackupDiffSummary {
  let newMachinesCount = 0;
  let updatedMachinesCount = 0;
  let unchangedMachinesCount = 0;

  const existingSet = new Set(existingMachineIds);
  backup.machines.forEach((m) => {
    if (!existingSet.has(m.id)) {
      newMachinesCount++;
    } else {
      updatedMachinesCount++;
    }
  });

  return {
    newMachinesCount,
    updatedMachinesCount,
    unchangedMachinesCount,
    fieldsCount: backup.fields?.length || 0,
    customersCount: backup.customers?.length || 0,
    remindersCount: backup.reminders?.length || 0,
    exportedAt: backup.exportedAt,
  };
}
