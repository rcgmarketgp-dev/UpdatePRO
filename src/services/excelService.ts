import * as XLSX from 'xlsx';
import { AppSettings, FieldDefinition, Machine, StatusDefinition } from '../types';
import { formatDate } from '../utils/jalali';

export interface ParsedExcelData {
  headers: string[];
  rows: Record<string, string>[];
}

export interface ParsedWorkbook {
  fileName: string;
  sheetNames: string[];
  sheets: Record<string, ParsedExcelData>;
}

function parseWorksheet(worksheet: XLSX.WorkSheet): ParsedExcelData {
  const rawRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(worksheet, { defval: '' });
  if (rawRows.length === 0) {
    // Fallback to header row extraction if sheet only has headers
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(worksheet, { header: 1, defval: '' });
    if (aoa.length > 0 && Array.isArray(aoa[0])) {
      const headers = aoa[0].map((c) => String(c || '').trim()).filter(Boolean);
      return { headers, rows: [] };
    }
    return { headers: [], rows: [] };
  }

  const headers = Object.keys(rawRows[0]);
  const rows = rawRows.map((row) => {
    const clean: Record<string, string> = {};
    headers.forEach((h) => {
      clean[h] = row[h] !== undefined && row[h] !== null ? String(row[h]).trim() : '';
    });
    return clean;
  });

  return { headers, rows };
}

export async function parseExcelWorkbook(file: File): Promise<ParsedWorkbook> {
  const buffer = await file.arrayBuffer();
  const workbook = XLSX.read(buffer, { type: 'array' });
  const sheetNames = workbook.SheetNames;
  const sheets: Record<string, ParsedExcelData> = {};

  sheetNames.forEach((name) => {
    sheets[name] = parseWorksheet(workbook.Sheets[name]);
  });

  return {
    fileName: file.name,
    sheetNames,
    sheets,
  };
}

export async function parseSpreadsheetFile(file: File): Promise<ParsedExcelData> {
  const wb = await parseExcelWorkbook(file);
  const first = wb.sheetNames[0];
  return first ? wb.sheets[first] : { headers: [], rows: [] };
}

const ALIASES: Record<string, string[]> = {
  model: ['model', 'مدل', 'مدل دستگاه', 'نام دستگاه', 'name'],
  brand: ['brand', 'برند', 'سازنده', 'مارک'],
  machineType: ['type', 'machine type', 'نوع', 'نوع دستگاه', 'دسته'],
  year: ['year', 'سال', 'سال ساخت'],
  originCountry: ['country', 'origin', 'کشور', 'کشور سازنده'],
  serialNumber: ['serial', 'serial number', 'سریال', 'شماره سریال'],
  workingDimensions: ['dimensions', 'ابعاد', 'ابعاد کاری'],
  motorPower: ['power', 'motor', 'قدرت', 'قدرت موتور', 'اسپیندل'],
  voltagePhase: ['voltage', 'ولتاژ', 'فاز'],
  weight: ['weight', 'وزن'],
  axesHeads: ['axes', 'heads', 'محور', 'ایستگاه'],
  controlSystem: ['control', 'کنترل', 'سیستم کنترل'],
  conditionNotes: ['condition', 'وضعیت فنی', 'توضیحات فنی'],
  purchasePrice: ['purchase', 'buy', 'قیمت خرید', 'خرید'],
  salePrice: ['sale', 'sell', 'price', 'قیمت فروش', 'قیمت'],
  description: ['description', 'desc', 'توضیحات'],
};

export function suggestFieldMapping(
  excelHeaders: string[],
  fields: FieldDefinition[]
): Record<string, string> {
  const mapping: Record<string, string> = {};
  excelHeaders.forEach((header) => {
    const norm = header.toLowerCase().trim();
    const directField = fields.find(
      (f) => f.label.toLowerCase() === norm || f.key.toLowerCase() === norm
    );
    if (directField) {
      mapping[header] = directField.key;
      return;
    }
    for (const [key, aliasList] of Object.entries(ALIASES)) {
      if (aliasList.some((a) => norm.includes(a) || a.includes(norm))) {
        if (fields.some((f) => f.key === key)) {
          mapping[header] = key;
          return;
        }
      }
    }
    mapping[header] = '';
  });
  return mapping;
}

export function downloadImportTemplate(fields: FieldDefinition[]): void {
  const visible = [...fields].sort((a, b) => a.order - b.order);
  const headers = visible.map((f) => f.label);
  const sampleRow: Record<string, string | number> = {};
  visible.forEach((f) => {
    switch (f.key) {
      case 'model':
        sampleRow[f.label] = 'Homag Venture 113M';
        break;
      case 'brand':
        sampleRow[f.label] = 'Homag';
        break;
      case 'machineType':
        sampleRow[f.label] = 'CNC روتر';
        break;
      case 'year':
        sampleRow[f.label] = 2021;
        break;
      case 'originCountry':
        sampleRow[f.label] = 'آلمان';
        break;
      case 'serialNumber':
        sampleRow[f.label] = 'HMG-2021-9011';
        break;
      case 'purchasePrice':
        sampleRow[f.label] = 1600000000;
        break;
      case 'salePrice':
        sampleRow[f.label] = 2100000000;
        break;
      default:
        sampleRow[f.label] = f.type === 'number' ? 1000 : '';
    }
  });

  const ws = XLSX.utils.json_to_sheet([sampleRow], { header: headers });
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'Machines Template');
  XLSX.writeFile(wb, 'RCG-Machines-Template.xlsx');
}

export function exportMachinesToSpreadsheet(
  machines: Machine[],
  fields: FieldDefinition[],
  statuses: StatusDefinition[],
  settings: AppSettings,
  format: 'xlsx' | 'csv'
): void {
  const activeFields = [...fields].filter((f) => f.visible).sort((a, b) => a.order - b.order);
  const rows = machines.map((m) => {
    const statusLabel = statuses.find((s) => s.id === m.statusId)?.label || m.statusId;
    const obj: Record<string, string | number> = {
      'شناسه': m.id,
      'وضعیت': statusLabel,
    };
    activeFields.forEach((f) => {
      const val = f.key === 'model' ? m.model : f.key === 'brand' ? m.brand : f.key === 'machineType' ? m.machineType : m.specs[f.key];
      obj[f.label] = Array.isArray(val) ? val.join('، ') : val !== undefined && val !== null ? String(val) : '';
    });
    obj['تاریخ بروزرسانی'] = formatDate(m.updatedAt, settings.calendar, false);
    return obj;
  });

  const ws = XLSX.utils.json_to_sheet(rows);
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, ws, 'RCG Machines');
  const filename = `RCG-Inventory-${new Date().toISOString().slice(0, 10)}.${format}`;
  XLSX.writeFile(wb, filename, { bookType: format });
}
