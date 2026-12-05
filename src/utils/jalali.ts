// Exact Jalali (Shamsi) <-> Gregorian conversion utilities and Persian number formatting

const PERSIAN_DIGITS = ['۰', '۱', '۲', '۳', '۴', '۵', '۶', '۷', '۸', '۹'];

export const JALALI_MONTHS = [
  'فروردین',
  'اردیبهشت',
  'خرداد',
  'تیر',
  'مرداد',
  'شهریور',
  'مهر',
  'آبان',
  'آذر',
  'دی',
  'بهمن',
  'اسفند',
];

export const JALALI_WEEKDAYS = ['ش', 'ی', 'د', 'س', 'چ', 'پ', 'ج'];

export function toPersianDigits(input: string | number): string {
  return String(input).replace(/\d/g, (d) => PERSIAN_DIGITS[Number(d)]);
}

export function toEnglishDigits(input: string): string {
  return input
    .replace(/[۰-۹]/g, (d) => String(PERSIAN_DIGITS.indexOf(d)))
    .replace(/[٠-٩]/g, (d) => String('٠١٢٣٤٥٦٧٨٩'.indexOf(d)));
}

function div(a: number, b: number): number {
  return Math.trunc(a / b);
}

function mod(a: number, b: number): number {
  return a - Math.trunc(a / b) * b;
}

function g2d(gy: number, gm: number, gd: number): number {
  let d =
    div((gy + div(gm - 8, 6) + 100100) * 1461, 4) +
    div(153 * mod(gm + 9, 12) + 2, 5) +
    gd -
    34840408;
  d = d - div(div(gy + 100100 + div(gm - 8, 6), 100) * 3, 4) + 752;
  return d;
}

function d2g(jdn: number): { gy: number; gm: number; gd: number } {
  let j = 4 * jdn + 139361631;
  j = j + div(div(4 * jdn + 183187720, 146097) * 3, 4) * 4 - 3908;
  const i = div(mod(j, 1461), 4) * 5 + 308;
  const gd = div(mod(i, 153), 5) + 1;
  const gm = mod(div(i, 153), 12) + 1;
  const gy = div(j, 1461) - 100100 + div(8 - gm, 6);
  return { gy, gm, gd };
}

function jalCal(jy: number) {
  const breaks = [
    -61, 9, 38, 199, 426, 686, 756, 818, 1111, 1181, 1210, 1635, 2060, 2097,
    2192, 2262, 2324, 2394, 2456, 3178,
  ];
  const bl = breaks.length;
  const gy = jy + 621;
  let leapJ = -14;
  let jp = breaks[0];
  let jump = 0;

  for (let i = 1; i < bl; i++) {
    const jm = breaks[i];
    jump = jm - jp;
    if (jy < jm) break;
    leapJ = leapJ + div(jump, 33) * 8 + div(mod(jump, 33), 4);
    jp = jm;
  }
  let n = jy - jp;
  leapJ = leapJ + div(n, 33) * 8 + div(mod(n, 33) + 3, 4);
  if (mod(jump, 33) === 4 && jump - n === 4) leapJ += 1;
  const leapG = div(gy, 4) - div((div(gy, 100) + 1) * 3, 4) - 150;
  const march = 20 + leapJ - leapG;
  if (jump - n < 6) n = n - jump + div(jump + 4, 33) * 33;
  let leap = mod(mod(n + 1, 33) - 1, 4);
  if (leap === -1) leap = 4;
  return { leap, gy, march };
}

export function j2d(jy: number, jm: number, jd: number): number {
  const r = jalCal(jy);
  return g2d(r.gy, 3, r.march) + (jm - 1) * 31 - div(jm, 7) * (jm - 7) + jd - 1;
}

export function d2j(jdn: number): { jy: number; jm: number; gd: number; jd: number } {
  const g = d2g(jdn);
  let jy = g.gy - 621;
  const r = jalCal(jy);
  const jdn1f = g2d(g.gy, 3, r.march);
  let k = jdn - jdn1f;
  let jm: number;
  let jd: number;
  if (k >= 0) {
    if (k <= 185) {
      jm = 1 + div(k, 31);
      jd = mod(k, 31) + 1;
      return { jy, jm, jd, gd: g.gd };
    }
    k -= 186;
  } else {
    jy -= 1;
    k += 179;
    if (r.leap === 1) k += 1;
  }
  jm = 7 + div(k, 30);
  jd = mod(k, 30) + 1;
  return { jy, jm, jd, gd: g.gd };
}

export function gregorianToJalali(gy: number, gm: number, gd: number) {
  const { jy, jm, jd } = d2j(g2d(gy, gm, gd));
  return { jy, jm, jd };
}

export function jalaliToGregorian(jy: number, jm: number, jd: number) {
  return d2g(j2d(jy, jm, jd));
}

export function jalaliMonthLength(jy: number, jm: number): number {
  if (jm <= 6) return 31;
  if (jm <= 11) return 30;
  return jalCal(jy).leap === 0 ? 30 : 29;
}

export function formatDate(
  dateStr: string | undefined,
  calendar: 'jalali' | 'gregorian' = 'jalali',
  withTime = false
): string {
  if (!dateStr) return '—';
  const d = new Date(dateStr);
  if (Number.isNaN(d.getTime())) return dateStr;

  const pad = (n: number) => String(n).padStart(2, '0');
  const timePart = withTime ? ` - ${pad(d.getHours())}:${pad(d.getMinutes())}` : '';

  if (calendar === 'gregorian') {
    const out = `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}${timePart}`;
    return toPersianDigits(out);
  }

  const { jy, jm, jd } = gregorianToJalali(d.getFullYear(), d.getMonth() + 1, d.getDate());
  return toPersianDigits(`${jy}/${pad(jm)}/${pad(jd)}${timePart}`);
}

export function getTodayJalali() {
  const now = new Date();
  return gregorianToJalali(now.getFullYear(), now.getMonth() + 1, now.getDate());
}

export function formatPrice(
  amountInToman: number | string | undefined,
  currency: 'toman' | 'rial' = 'toman',
  persianDigits = true
): string {
  const num = Number(amountInToman);
  if (!num || Number.isNaN(num)) return 'توافقی';
  const finalVal = currency === 'rial' ? Math.round(num * 10) : Math.round(num);
  const formatted = finalVal.toLocaleString('en-US');
  const unit = currency === 'rial' ? 'ریال' : 'تومان';
  const res = `${formatted} ${unit}`;
  return persianDigits ? toPersianDigits(res) : res;
}

export function formatNumber(val: number | string | undefined, persianDigits = true): string {
  const num = Number(val);
  if (Number.isNaN(num)) return String(val ?? '—');
  const formatted = num.toLocaleString('en-US');
  return persianDigits ? toPersianDigits(formatted) : formatted;
}

export type BotPresenceTone = 'online' | 'recent' | 'offline' | 'none';

export interface BotPresenceInfo {
  tone: BotPresenceTone;
  isOnline: boolean;
  label: string;
  exactTime: string;
}

export const BOT_ONLINE_WINDOW_MS = 5 * 60 * 1000;

export function formatBotPresence(
  lastActivityIso: string | undefined,
  nowMs: number,
  calendar: 'jalali' | 'gregorian' = 'jalali'
): BotPresenceInfo {
  if (!lastActivityIso) {
    return {
      tone: 'none',
      isOnline: false,
      label: 'بدون تعامل با ربات',
      exactTime: '—',
    };
  }

  const ts = new Date(lastActivityIso).getTime();
  if (Number.isNaN(ts)) {
    return {
      tone: 'none',
      isOnline: false,
      label: 'نامشخص',
      exactTime: '—',
    };
  }

  const exactTime = formatDate(lastActivityIso, calendar, true);
  const diffMs = Math.max(0, nowMs - ts);

  if (diffMs <= BOT_ONLINE_WINDOW_MS) {
    const mins = Math.floor(diffMs / 60000);
    return {
      tone: 'online',
      isOnline: true,
      label: mins < 1 ? 'آنلاین · لحظاتی پیش' : `آنلاین · ${toPersianDigits(mins)} دقیقه پیش`,
      exactTime,
    };
  }

  const mins = Math.floor(diffMs / 60000);
  if (mins < 60) {
    return {
      tone: 'recent',
      isOnline: false,
      label: `${toPersianDigits(mins)} دقیقه پیش`,
      exactTime,
    };
  }

  const hours = Math.floor(mins / 60);
  if (hours < 24) {
    return {
      tone: 'recent',
      isOnline: false,
      label: `${toPersianDigits(hours)} ساعت پیش`,
      exactTime,
    };
  }

  const days = Math.floor(hours / 24);
  return {
    tone: 'offline',
    isOnline: false,
    label: days === 1 ? 'آفلاین · دیروز' : `آفلاین · ${toPersianDigits(days)} روز پیش`,
    exactTime,
  };
}
