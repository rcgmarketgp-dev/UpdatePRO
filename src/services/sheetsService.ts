import { FieldDefinition, Machine } from '../types';
import { googleApiFetch } from './googleAuth';

const SHEETS_API = 'https://sheets.googleapis.com/v4/spreadsheets';
const DRIVE_API = 'https://www.googleapis.com/drive/v3';

export interface SpreadsheetSummary {
  id: string;
  name: string;
}

const SYSTEM_COLUMNS = [
  '__id',
  '__statusId',
  '__coverPhotoId',
  '__driveFolderId',
  '__beforeFolderId',
  '__afterFolderId',
  '__docsFolderId',
  '__updatedAt',
  '__createdAt',
  '__notes',
  '__soldInfoJson',
  '__photosJson',
  '__overhaulLogsJson',
  '__documentsJson',
  '__statusHistoryJson',
  '__publicShareJson',
  '__isDeleted',
  '__photoDirectoryPath',
  '__photoDirectoryDriveId',
  '__previewPhotoIdsJson',
];

export async function listUserSpreadsheets(token: string): Promise<SpreadsheetSummary[]> {
  const q = `mimeType = 'application/vnd.google-apps.spreadsheet' and trashed = false`;
  const url = `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&orderBy=modifiedTime desc&pageSize=30`;
  const res = await googleApiFetch(url, token);
  if (!res.ok) throw new Error('خطا در دریافت لیست گوگل شیت‌ها');
  const data = await res.json();
  return (data.files || []) as SpreadsheetSummary[];
}

export async function getSpreadsheetMetadata(
  token: string,
  spreadsheetId: string
): Promise<{ title: string; sheetTabs: { sheetId: number; title: string }[] }> {
  const res = await googleApiFetch(
    `${SHEETS_API}/${spreadsheetId}?fields=properties.title,sheets.properties(sheetId,title)`,
    token
  );
  if (!res.ok) throw new Error('خطا در دریافت اطلاعات فایل گوگل شیت');
  const data = await res.json();
  return {
    title: data.properties?.title || 'RCG Machines',
    sheetTabs: (data.sheets || []).map((s: { properties: { sheetId: number; title: string } }) => ({
      sheetId: s.properties.sheetId,
      title: s.properties.title,
    })),
  };
}

export async function findOrCreateRCGSpreadsheet(
  token: string,
  preferredId?: string
): Promise<{ spreadsheetId: string; spreadsheetName: string; tabName: string }> {
  if (preferredId) {
    try {
      const meta = await getSpreadsheetMetadata(token, preferredId);
      const machinesTab = meta.sheetTabs.find((t) => t.title === 'Machines') || meta.sheetTabs[0];
      return {
        spreadsheetId: preferredId,
        spreadsheetName: meta.title,
        tabName: machinesTab.title,
      };
    } catch {
      // Fallback to search/create if deleted
    }
  }

  const q = `mimeType = 'application/vnd.google-apps.spreadsheet' and name = 'RCG Machines' and trashed = false`;
  const searchRes = await googleApiFetch(
    `${DRIVE_API}/files?q=${encodeURIComponent(q)}&fields=files(id,name)&pageSize=5`,
    token
  );
  if (searchRes.ok) {
    const searchData = await searchRes.json();
    if (searchData.files && searchData.files.length > 0) {
      const existingId = searchData.files[0].id as string;
      const meta = await getSpreadsheetMetadata(token, existingId);
      const tab = meta.sheetTabs.find((t) => t.title === 'Machines') || meta.sheetTabs[0];
      return {
        spreadsheetId: existingId,
        spreadsheetName: meta.title,
        tabName: tab.title,
      };
    }
  }

  // Create new spreadsheet named "RCG Machines" with "Machines" tab
  const createRes = await googleApiFetch(SHEETS_API, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      properties: { title: 'RCG Machines', locale: 'fa_IR' },
      sheets: [{ properties: { title: 'Machines', rightToLeft: true } }],
    }),
  });
  if (!createRes.ok) {
    throw new Error('خطا در ساخت اسپردشیت RCG Machines');
  }
  const created = await createRes.json();
  return {
    spreadsheetId: created.spreadsheetId,
    spreadsheetName: 'RCG Machines',
    tabName: 'Machines',
  };
}

function buildHeaderRow(fields: FieldDefinition[]): string[] {
  const sorted = [...fields].sort((a, b) => a.order - b.order);
  return [...SYSTEM_COLUMNS, ...sorted.map((f) => f.key)];
}

export async function syncHeadersToSheet(
  token: string,
  spreadsheetId: string,
  tabName: string,
  fields: FieldDefinition[]
): Promise<void> {
  const headers = buildHeaderRow(fields);
  const range = `'${tabName}'!A1`;
  const res = await googleApiFetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: [headers] }),
    }
  );
  if (!res.ok) throw new Error('خطا در بروزرسانی ستون‌های گوگل شیت');
}

function serializeMachineToRow(machine: Machine, headers: string[]): string[] {
  return headers.map((col) => {
    switch (col) {
      case '__id':
        return machine.id;
      case '__statusId':
        return machine.statusId;
      case '__coverPhotoId':
        return machine.coverPhotoId || '';
      case '__driveFolderId':
        return machine.driveFolderId || '';
      case '__beforeFolderId':
        return machine.beforeFolderId || '';
      case '__afterFolderId':
        return machine.afterFolderId || '';
      case '__docsFolderId':
        return machine.docsFolderId || '';
      case '__updatedAt':
        return machine.updatedAt;
      case '__createdAt':
        return machine.createdAt;
      case '__notes':
        return machine.notes || '';
      case '__soldInfoJson':
        return machine.soldInfo ? JSON.stringify(machine.soldInfo) : '';
      case '__photosJson':
        return JSON.stringify(machine.photos || []);
      case '__overhaulLogsJson':
        return JSON.stringify(machine.overhaulLogs || []);
      case '__documentsJson':
        return JSON.stringify(machine.documents || []);
      case '__statusHistoryJson':
        return JSON.stringify(machine.statusHistory || []);
      case '__publicShareJson':
        return machine.publicShare ? JSON.stringify(machine.publicShare) : '';
      case '__isDeleted':
        return machine.isDeleted ? 'true' : 'false';
      case '__photoDirectoryPath':
        return machine.photoDirectoryPath || '';
      case '__photoDirectoryDriveId':
        return machine.photoDirectoryDriveId || '';
      case '__previewPhotoIdsJson':
        return JSON.stringify(machine.previewPhotoIds || []);
      case 'model':
        return String(machine.model || machine.specs.model || '');
      case 'brand':
        return String(machine.brand || machine.specs.brand || '');
      case 'machineType':
        return String(machine.machineType || machine.specs.machineType || '');
      default: {
        const val = machine.specs[col];
        if (Array.isArray(val)) return val.join(', ');
        return val !== undefined && val !== null ? String(val) : '';
      }
    }
  });
}

function safeJsonParse<T>(raw: string | undefined, fallback: T): T {
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export async function fetchMachinesFromSheet(
  token: string,
  spreadsheetId: string,
  tabName: string,
  fields: FieldDefinition[]
): Promise<{ machines: Machine[]; headerKeys: string[] }> {
  const range = `'${tabName}'!A1:ZZ2000`;
  const res = await googleApiFetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}`,
    token
  );
  if (!res.ok) throw new Error('خطا در خواندن اطلاعات از گوگل شیت');
  const data = await res.json();
  const rows: string[][] = data.values || [];

  if (rows.length === 0) {
    await syncHeadersToSheet(token, spreadsheetId, tabName, fields);
    return { machines: [], headerKeys: buildHeaderRow(fields) };
  }

  const headers = rows[0];
  const machines: Machine[] = [];

  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (!row || row.every((cell) => !cell)) continue;
    const getVal = (key: string) => {
      const idx = headers.indexOf(key);
      return idx >= 0 ? row[idx] || '' : '';
    };

    const id = getVal('__id') || `sheet_row_${i + 1}`;
    const specs: Record<string, string | number | boolean | string[]> = {};
    fields.forEach((f) => {
      const raw = getVal(f.key);
      if (raw === '') return;
      if (f.type === 'number' || f.type === 'price') {
        const n = Number(raw.replace(/,/g, ''));
        specs[f.key] = Number.isNaN(n) ? raw : n;
      } else if (f.type === 'yes-no') {
        specs[f.key] = raw === 'true' || raw === 'بله';
      } else if (f.type === 'multi-select') {
        specs[f.key] = raw.split(',').map((s) => s.trim()).filter(Boolean);
      } else {
        specs[f.key] = raw;
      }
    });

    const model = String(specs.model || getVal('model') || 'دستگاه بدون نام');
    const brand = String(specs.brand || getVal('brand') || '');
    const machineType = String(specs.machineType || getVal('machineType') || 'سایر');

    machines.push({
      id,
      sheetRowIndex: i + 1,
      model,
      brand,
      machineType,
      statusId: getVal('__statusId') || 'overhauling',
      specs,
      photos: safeJsonParse(getVal('__photosJson'), []),
      coverPhotoId: getVal('__coverPhotoId') || undefined,
      driveFolderId: getVal('__driveFolderId') || undefined,
      beforeFolderId: getVal('__beforeFolderId') || undefined,
      afterFolderId: getVal('__afterFolderId') || undefined,
      docsFolderId: getVal('__docsFolderId') || undefined,
      overhaulLogs: safeJsonParse(getVal('__overhaulLogsJson'), []),
      documents: safeJsonParse(getVal('__documentsJson'), []),
      statusHistory: safeJsonParse(getVal('__statusHistoryJson'), []),
      notes: getVal('__notes') || '',
      createdAt: getVal('__createdAt') || new Date().toISOString(),
      updatedAt: getVal('__updatedAt') || new Date().toISOString(),
      soldInfo: safeJsonParse(getVal('__soldInfoJson'), undefined),
      publicShare: safeJsonParse(getVal('__publicShareJson'), undefined),
      isDeleted: getVal('__isDeleted') === 'true',
      photoDirectoryPath: getVal('__photoDirectoryPath') || undefined,
      photoDirectoryDriveId: getVal('__photoDirectoryDriveId') || undefined,
      previewPhotoIds: safeJsonParse(getVal('__previewPhotoIdsJson'), undefined),
    });
  }

  return { machines, headerKeys: headers };
}

export async function upsertMachineToSheet(
  token: string,
  spreadsheetId: string,
  tabName: string,
  machine: Machine,
  fields: FieldDefinition[],
  forceOverwrite = false
): Promise<{ conflict?: Machine }> {
  const { machines: remoteMachines } = await fetchMachinesFromSheet(token, spreadsheetId, tabName, fields);
  const headers = buildHeaderRow(fields);
  await syncHeadersToSheet(token, spreadsheetId, tabName, fields);

  const remoteMatch = remoteMachines.find((m) => m.id === machine.id);
  if (
    !forceOverwrite &&
    remoteMatch &&
    remoteMatch.updatedAt &&
    machine.updatedAt &&
    new Date(remoteMatch.updatedAt).getTime() > new Date(machine.updatedAt).getTime()
  ) {
    return { conflict: remoteMatch };
  }

  const rowValues = serializeMachineToRow(machine, headers);

  if (remoteMatch?.sheetRowIndex) {
    const range = `'${tabName}'!A${remoteMatch.sheetRowIndex}`;
    const res = await googleApiFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}?valueInputOption=USER_ENTERED`,
      token,
      {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
    if (!res.ok) throw new Error('خطا در بروزرسانی ردیف گوگل شیت');
  } else {
    const range = `'${tabName}'!A1`;
    const res = await googleApiFetch(
      `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(range)}:append?valueInputOption=USER_ENTERED&insertDataOption=INSERT_ROWS`,
      token,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ values: [rowValues] }),
      }
    );
    if (!res.ok) throw new Error('خطا در افزودن ردیف به گوگل شیت');
  }

  return {};
}

export async function pushAllMachinesToSheet(
  token: string,
  spreadsheetId: string,
  tabName: string,
  machines: Machine[],
  fields: FieldDefinition[]
): Promise<void> {
  const headers = buildHeaderRow(fields);
  const rows = [headers, ...machines.map((m) => serializeMachineToRow(m, headers))];

  // Clear then write full sheet cleanly
  await googleApiFetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${tabName}'!A1:ZZ2000`)}:clear`,
    token,
    { method: 'POST' }
  );

  const res = await googleApiFetch(
    `${SHEETS_API}/${spreadsheetId}/values/${encodeURIComponent(`'${tabName}'!A1`)}?valueInputOption=USER_ENTERED`,
    token,
    {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ values: rows }),
    }
  );
  if (!res.ok) throw new Error('خطا در همگام‌سازی کامل با گوگل شیت');
}

export async function deleteMachineRowFromSheet(
  token: string,
  spreadsheetId: string,
  tabName: string,
  machineId: string,
  fields: FieldDefinition[]
): Promise<void> {
  const { machines } = await fetchMachinesFromSheet(token, spreadsheetId, tabName, fields);
  const target = machines.find((m) => m.id === machineId);
  if (!target?.sheetRowIndex) return;

  const meta = await getSpreadsheetMetadata(token, spreadsheetId);
  const tab = meta.sheetTabs.find((t) => t.title === tabName);
  if (!tab) return;

  const res = await googleApiFetch(`${SHEETS_API}/${spreadsheetId}:batchUpdate`, token, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      requests: [
        {
          deleteDimension: {
            range: {
              sheetId: tab.sheetId,
              dimension: 'ROWS',
              startIndex: target.sheetRowIndex - 1,
              endIndex: target.sheetRowIndex,
            },
          },
        },
      ],
    }),
  });
  if (!res.ok) throw new Error('خطا در حذف ردیف از گوگل شیت');
}
