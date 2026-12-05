import {
  ActivityLogEntry,
  AppSettings,
  CardDisplayConfig,
  CustomerLead,
  FieldDefinition,
  FieldPreset,
  Machine,
  MaintenanceReminder,
  StatusDefinition,
} from '../types';

export const DEFAULT_FIELDS: FieldDefinition[] = [
  { id: 'f_model', key: 'model', label: 'مدل دستگاه', type: 'text', required: true, visible: true, order: 0, category: 'basic', isSystem: true },
  { id: 'f_brand', key: 'brand', label: 'برند / سازنده', type: 'text', required: true, visible: true, order: 1, category: 'basic', isSystem: true },
  {
    id: 'f_type',
    key: 'machineType',
    label: 'نوع دستگاه',
    type: 'dropdown',
    required: true,
    visible: true,
    order: 2,
    category: 'basic',
    isSystem: true,
    options: ['CNC روتر', 'اره دورکن (پنل‌سا)', 'لبه چسبان (Edge Bander)', 'سوراخ‌کار چندمحور', 'پرس وکیوم ممبران', 'برش لیزر چوب', 'سایر'],
  },
  { id: 'f_year', key: 'year', label: 'سال ساخت', type: 'number', visible: true, order: 3, category: 'basic' },
  {
    id: 'f_origin',
    key: 'originCountry',
    label: 'کشور سازنده',
    type: 'dropdown',
    visible: true,
    order: 4,
    category: 'basic',
    options: ['آلمان', 'ایتالیا', 'اتریش', 'ترکیه', 'چین', 'تایوان', 'ایران'],
  },
  { id: 'f_serial', key: 'serialNumber', label: 'شماره سریال', type: 'text', visible: true, order: 5, category: 'basic' },
  { id: 'f_dims', key: 'workingDimensions', label: 'ابعاد کاری', type: 'text', visible: true, order: 6, category: 'technical', unit: 'mm' },
  { id: 'f_power', key: 'motorPower', label: 'قدرت موتور / اسپیندل', type: 'text', visible: true, order: 7, category: 'technical', unit: 'kW' },
  {
    id: 'f_voltage',
    key: 'voltagePhase',
    label: 'ولتاژ و فاز',
    type: 'dropdown',
    visible: true,
    order: 8,
    category: 'technical',
    options: ['۳۸۰ ولت / سه فاز', '۲۲۰ ولت / تک فاز', '۳۸۰-۴۰۰ ولت صنعتی'],
  },
  { id: 'f_weight', key: 'weight', label: 'وزن دستگاه', type: 'number', visible: true, order: 9, category: 'technical', unit: 'kg' },
  { id: 'f_axes', key: 'axesHeads', label: 'تعداد محور / ایستگاه', type: 'text', visible: true, order: 10, category: 'technical' },
  { id: 'f_control', key: 'controlSystem', label: 'سیستم کنترل', type: 'text', visible: true, order: 11, category: 'technical' },
  { id: 'f_cond', key: 'conditionNotes', label: 'وضعیت فنی و اورهال', type: 'text', visible: true, order: 12, category: 'technical' },
  { id: 'f_buy', key: 'purchasePrice', label: 'قیمت خرید', type: 'price', visible: true, order: 13, category: 'financial' },
  { id: 'f_sell', key: 'salePrice', label: 'قیمت فروش پیشنهادی', type: 'price', visible: true, order: 14, category: 'financial' },
  { id: 'f_desc', key: 'description', label: 'توضیحات تکمیلی', type: 'text', visible: true, order: 15, category: 'custom' },
];

export const DEFAULT_PRESETS: FieldPreset[] = [
  {
    id: 'preset_cnc',
    name: 'پکیج مشخصات CNC روتر',
    machineType: 'CNC روتر',
    fieldKeys: ['model', 'brand', 'machineType', 'year', 'originCountry', 'serialNumber', 'workingDimensions', 'motorPower', 'voltagePhase', 'axesHeads', 'controlSystem', 'conditionNotes', 'purchasePrice', 'salePrice', 'description'],
  },
  {
    id: 'preset_saw',
    name: 'پکیج مشخصات اره دورکن',
    machineType: 'اره دورکن (پنل‌سا)',
    fieldKeys: ['model', 'brand', 'machineType', 'year', 'originCountry', 'serialNumber', 'workingDimensions', 'motorPower', 'voltagePhase', 'weight', 'conditionNotes', 'purchasePrice', 'salePrice', 'description'],
  },
  {
    id: 'preset_edge',
    name: 'پکیج مشخصات لبه چسبان',
    machineType: 'لبه چسبان (Edge Bander)',
    fieldKeys: ['model', 'brand', 'machineType', 'year', 'originCountry', 'serialNumber', 'motorPower', 'voltagePhase', 'weight', 'axesHeads', 'controlSystem', 'conditionNotes', 'purchasePrice', 'salePrice', 'description'],
  },
];

export const DEFAULT_STATUSES: StatusDefinition[] = [
  { id: 'overhauling', label: 'در حال اورهال', color: '#FF7A1A', tone: 'amber', order: 0, isDefault: true },
  { id: 'ready', label: 'آماده فروش', color: '#10B981', tone: 'emerald', order: 1, isDefault: true },
  { id: 'sold', label: 'فروخته شده', color: '#1E6BFF', tone: 'blue', order: 2, isDefault: true },
];

export const LEGACY_SHARE_CAPTION_TEMPLATE = `🏭 *{{model}}*
برند: {{brand}} | نوع: {{machineType}}{{yearLine}}
{{statusLine}}
{{specsSection}}
{{priceLine}}
{{linkLine}}
{{contactSection}}
📅 تاریخ: {{date}}`;

export const DEFAULT_SHARE_CAPTION_TEMPLATE = `🏭 {{model}}
━━━━━━━━━━━━━━━━━━
🏷️ برند: {{brand}}
⚙️ نوع دستگاه: {{machineType}}
{{yearLine}}
{{statusLine}}

{{specsSection}}

{{priceLine}}
{{linkLine}}
━━━━━━━━━━━━━━━━━━
{{contactSection}}
🗓️ تاریخ استعلام: {{date}}`;

export const DEFAULT_EMAIL_SUBJECT_TEMPLATE =
  'معرفی و مشخصات فنی {{model}} ({{brand}}) — {{companyName}}';

export const DEFAULT_CARD_DISPLAY_CONFIG: CardDisplayConfig = {
  showNameAndModel: true,
  showCustomerName: true,
  showBrand: true,
  showOriginCountry: true,
  showMotorPower: true,
  showWorkingDimensions: true,
  showSalePrice: true,
  showYear: true,
  showStatus: true,
  autoPlaySlideshow: true,
  slideshowIntervalSec: 3,
  extraFieldKeys: [],
};

export const DEFAULT_SETTINGS: AppSettings = {
  themeMode: 'light',
  colorTheme: 'rcg-navy',
  layoutStyle: 'sidebar',
  fontSize: 'md',
  density: 'comfortable',
  calendar: 'jalali',
  currency: 'toman',
  userRole: 'owner',
  companyName: 'گروه صنعتی RCG',
  companyTagline: 'تخصص در بازسازی، اورهال و تأمین ماشین‌آلات پیشرفته چوب و MDF',
  contactPhone: '۰۲۱-۶۶۱۲۳۴۵۶ / ۰۹۱۲-۳۴۵-۶۷۸۹',
  contactAddress: 'تهران، شهرک صنعتی چهاردانگه، بلوار صنعت، پلاک ۴۲',
  spreadsheetName: 'RCG Machines',
  driveRootFolderName: 'RCGapp',
  autoBackupSchedule: 'weekly',
  notificationsEnabled: true,
  shareCaptionTemplate: DEFAULT_SHARE_CAPTION_TEMPLATE,
  emailSubjectTemplate: DEFAULT_EMAIL_SUBJECT_TEMPLATE,
  cardDisplayConfig: DEFAULT_CARD_DISPLAY_CONFIG,
};

export const DEMO_MACHINES: Machine[] = [
  {
    id: 'rcg_m_101',
    model: 'Homag Centateq P-110 (اورهال کامل)',
    brand: 'Homag',
    machineType: 'CNC روتر',
    statusId: 'ready',
    specs: {
      model: 'Homag Centateq P-110 (اورهال کامل)',
      brand: 'Homag',
      machineType: 'CNC روتر',
      year: 2019,
      originCountry: 'آلمان',
      serialNumber: 'HMG-2019-88412',
      workingDimensions: '2100 × 3100 × 250 mm',
      motorPower: '9 kW HSD اسپیندل آب‌خنک',
      voltagePhase: '۳۸۰ ولت / سه فاز',
      weight: 2850,
      axesHeads: '۳ محور + کلگی ۱۲ مته سوراخ‌کار',
      controlSystem: 'PowerTouch / WoodWOP 7.2',
      conditionNotes: 'تعویض کامل ریل و واگن‌های Hiwin، سرویس پمپ وکیوم بکر آلمان، کالیبراسیون لیزری',
      purchasePrice: 1450000000,
      salePrice: 1890000000,
      description: 'مناسب خطوط تولید کابینت، کمد دیواری و برش‌های دقیق MDF با سرعت پیشروی بالا و میز وکیوم ۶ زونه.',
    },
    photos: [
      {
        id: 'ph_101_after',
        url: '/src/assets/images/cnc_router_after_1796193278314.jpg',
        thumbnailUrl: '/src/assets/images/cnc_router_after_1796193278314.jpg',
        name: 'CNC-After-Overhaul.jpg',
        category: 'after',
        order: 0,
        createdAt: '2026-11-12T09:00:00Z',
      },
      {
        id: 'ph_101_before',
        url: '/src/assets/images/cnc_router_before_1796193279353.jpg',
        thumbnailUrl: '/src/assets/images/cnc_router_before_1796193279353.jpg',
        name: 'CNC-Before-Overhaul.jpg',
        category: 'before',
        order: 1,
        createdAt: '2026-10-20T09:00:00Z',
      },
    ],
    coverPhotoId: 'ph_101_after',
    previewPhotoIds: ['ph_101_after', 'ph_101_before'],
    overhaulLogs: [
      {
        id: 'ov_101_1',
        date: '2026-10-24',
        title: 'بازسازی کامل محور X و Y',
        description: 'تعویض ریل‌های خطی سایز ۲۵ و واگن‌های بلبرینگی همراه با روغن‌کاری مرکزی اتوماتیک.',
        partsReplaced: 'ریل Hiwin HGR25 (4 عدد)، سنسور اینداکتیو Omron',
        cost: 78000000,
        technician: 'مهندس کریمی',
      },
      {
        id: 'ov_101_2',
        date: '2026-11-05',
        title: 'سرویس پمپ وکیوم و رنگ‌آمیزی صنعتی',
        description: 'تعویض تیغه‌های گرافیتی پمپ وکیوم ۲۵۰ مترمکعبی و رنگ الکترواستاتیک سرمه‌ای-سفید RCG.',
        partsReplaced: 'تیغه گرافیتی Becker، فیلتر هوا و روغن وکیوم',
        cost: 42000000,
        technician: 'تیم فنی RCG',
      },
    ],
    documents: [
      {
        id: 'doc_101_1',
        name: 'برگه تست دقت و کالیبراسیون RCG.pdf',
        mimeType: 'application/pdf',
        size: 1240000,
        url: '#',
        uploadedAt: '2026-11-10T11:30:00Z',
      },
    ],
    statusHistory: [
      { id: 'sh_101_1', fromStatusId: null, toStatusId: 'overhauling', changedAt: '2026-10-20T08:00:00Z', note: 'ورود به کارگاه جهت اورهال کامل' },
      { id: 'sh_101_2', fromStatusId: 'overhauling', toStatusId: 'ready', changedAt: '2026-11-12T15:20:00Z', note: 'تایید کنترل کیفیت نهایی' },
    ],
    notes: 'تست برش ۲۴ ساعته با ورق ۱۶ میل پاک‌چوب بدون خطای ابعادی انجام شد. آماده تحویل فوری.',
    createdAt: '2026-10-20T08:00:00Z',
    updatedAt: '2026-11-12T15:20:00Z',
  },
  {
    id: 'rcg_m_102',
    model: 'Altendorf F45 ProDrive',
    brand: 'Altendorf',
    machineType: 'اره دورکن (پنل‌سا)',
    statusId: 'ready',
    specs: {
      model: 'Altendorf F45 ProDrive',
      brand: 'Altendorf',
      machineType: 'اره دورکن (پنل‌سا)',
      year: 2020,
      originCountry: 'آلمان',
      serialNumber: 'ALT-F45-20419',
      workingDimensions: 'طول ریل 3200 mm / عرض برش 1300 mm',
      motorPower: '5.5 kW اصلی + 0.75 kW خط‌زن',
      voltagePhase: '۳۸۰ ولت / سه فاز',
      weight: 1120,
      axesHeads: 'زاویه‌زن برقی ۰ تا ۴۶ درجه با نمایشگر دیجیتال',
      controlSystem: 'کنترلر دیجیتال ۲ محوره F45',
      conditionNotes: 'سرویس کامل واگن ریل آلومینیومی، تعویض تسمه تیغه اصلی و کالیبراسیون خط‌زن',
      purchasePrice: 680000000,
      salePrice: 895000000,
      description: 'دورکن افسانه‌ای آلتندورف آلمان با ریل بدون لقی، گونیای دیجیتال و موتور پرقدرت مناسب برش ورق‌های هایگلاس بدون لب‌پریدگی.',
    },
    photos: [
      {
        id: 'ph_102_after',
        url: '/src/assets/images/panel_saw_after_1796193279635.jpg',
        thumbnailUrl: '/src/assets/images/panel_saw_after_1796193279635.jpg',
        name: 'Altendorf-F45-Showroom.jpg',
        category: 'after',
        order: 0,
        createdAt: '2026-11-18T10:15:00Z',
      },
    ],
    coverPhotoId: 'ph_102_after',
    overhaulLogs: [
      {
        id: 'ov_102_1',
        date: '2026-11-14',
        title: 'بالانس محور اصلی و تعویض بلبرینگ SKF',
        description: 'تعویض بلبرینگ‌های اسپیندل اصلی و تیغه خط‌زن با نمونه اصلی SKF و تنظیم موازی ریل.',
        partsReplaced: 'بلبرینگ SKF سری 6205، تسمه Optibelt آلمانی',
        cost: 24500000,
        technician: 'استاد رضایی',
      },
    ],
    documents: [],
    statusHistory: [
      { id: 'sh_102_1', fromStatusId: null, toStatusId: 'overhauling', changedAt: '2026-11-08T09:00:00Z' },
      { id: 'sh_102_2', fromStatusId: 'overhauling', toStatusId: 'ready', changedAt: '2026-11-18T14:00:00Z' },
    ],
    notes: 'همراه با یک جفت تیغه اره و خط‌زن الماسه آکبند تحویل می‌شود.',
    createdAt: '2026-11-08T09:00:00Z',
    updatedAt: '2026-11-18T14:00:00Z',
  },
  {
    id: 'rcg_m_103',
    model: 'SCM Olimpic K360',
    brand: 'SCM',
    machineType: 'لبه چسبان (Edge Bander)',
    statusId: 'overhauling',
    specs: {
      model: 'SCM Olimpic K360',
      brand: 'SCM',
      machineType: 'لبه چسبان (Edge Bander)',
      year: 2018,
      originCountry: 'ایتالیا',
      serialNumber: 'SCM-K360-7712',
      workingDimensions: 'ضخامت نوار ۰.۴ تا ۳ میل / ارتفاع قطعه ۸ تا ۵۰ میل',
      motorPower: '7.8 kW',
      voltagePhase: '۳۸۰ ولت / سه فاز',
      weight: 1480,
      axesHeads: 'پیش‌فرز الماسه، دیگ چسب، سروته زن، فرز بالا و پایین، کرنر زن و پولیش',
      controlSystem: 'صفحه نمایش لمسی Orion One',
      conditionNotes: 'در حال تمیزکاری و تعویض المنت‌های دیگ چسب و شیرهای پنوماتیک Festo',
      purchasePrice: 720000000,
      salePrice: 980000000,
      description: 'لبه چسبان ۷ ایستگاهه تمام اتوماتیک SCM ایتالیا با کرنر زن دقیق برای نوارهای PVC ۱ و ۲ میل.',
    },
    photos: [
      {
        id: 'ph_103_after',
        url: '/src/assets/images/edge_bander_after_1796193279454.jpg',
        thumbnailUrl: '/src/assets/images/edge_bander_after_1796193279454.jpg',
        name: 'SCM-EdgeBander-Target.jpg',
        category: 'after',
        order: 0,
        createdAt: '2026-11-28T11:00:00Z',
      },
      {
        id: 'ph_103_before',
        url: '/src/assets/images/edge_bander_before_1796193278493.jpg',
        thumbnailUrl: '/src/assets/images/edge_bander_before_1796193278493.jpg',
        name: 'SCM-Before-Service.jpg',
        category: 'before',
        order: 1,
        createdAt: '2026-11-25T11:00:00Z',
      },
    ],
    coverPhotoId: 'ph_103_before',
    previewPhotoIds: ['ph_103_after', 'ph_103_before'],
    overhaulLogs: [
      {
        id: 'ov_103_1',
        date: '2026-11-27',
        title: 'دمونتاژ و تمیزکاری دیگ چسب تفلون',
        description: 'رسوب‌زدایی کامل دیگ چسب و سفارش روکش تفلون نو به همراه ترموکوپل دقیق.',
        partsReplaced: 'المنت کارتریجی ۵۰۰ وات (۳ عدد)، غلطک فشار سیلیکونی',
        cost: 19500000,
        technician: 'مهندس کریمی',
      },
    ],
    documents: [],
    statusHistory: [
      { id: 'sh_103_1', fromStatusId: null, toStatusId: 'overhauling', changedAt: '2026-11-25T10:00:00Z', note: 'شروع اورهال ایستگاه کرنر و دیگ چسب' },
    ],
    notes: 'پیش‌بینی اتمام اورهال تا ۱۰ روز آینده. رزرو بازدید مشتری از اصفهان ثبت شده.',
    createdAt: '2026-11-25T10:00:00Z',
    updatedAt: '2026-11-28T11:00:00Z',
  },
  {
    id: 'rcg_m_104',
    model: 'Biesse Rover A 1224',
    brand: 'Biesse',
    machineType: 'CNC روتر',
    statusId: 'sold',
    specs: {
      model: 'Biesse Rover A 1224',
      brand: 'Biesse',
      machineType: 'CNC روتر',
      year: 2017,
      originCountry: 'ایتالیا',
      serialNumber: 'BS-RVR-11092',
      workingDimensions: '1220 × 2440 × 180 mm',
      motorPower: '12 kW HSK-F63 تعویض ابزار اتوماتیک',
      voltagePhase: '۳۸۰ ولت / سه فاز',
      weight: 3400,
      axesHeads: '۴ محور (C-Axis) + مگزین ۱۲ ابزار خطی',
      controlSystem: 'bSolid / BH660',
      conditionNotes: 'اورهال کامل در کارگاه RCG با گارانتی ۶ ماهه',
      purchasePrice: 1320000000,
      salePrice: 1750000000,
      description: 'سی‌ان‌سی پرقدرت بیسه ایتالیا با سیستم تعویض ابزار اتوماتیک ۱۲ خشابی.',
    },
    photos: [
      {
        id: 'ph_104_after',
        url: '/src/assets/images/cnc_router_after_1796193278314.jpg',
        thumbnailUrl: '/src/assets/images/cnc_router_after_1796193278314.jpg',
        name: 'Biesse-Final.jpg',
        category: 'after',
        order: 0,
        createdAt: '2026-10-15T12:00:00Z',
      },
    ],
    coverPhotoId: 'ph_104_after',
    overhaulLogs: [
      {
        id: 'ov_104_1',
        date: '2026-10-02',
        title: 'تعویض درایو سروو محور Z و بال اسکرو',
        description: 'بازسازی کامل محور عمودی و تست تکرارپذیری در حد ۰.۰۲ میلی‌متر.',
        partsReplaced: 'بال اسکرو TBI، کوپلینگ الاستومری',
        cost: 64000000,
        technician: 'تیم فنی RCG',
      },
    ],
    documents: [],
    statusHistory: [
      { id: 'sh_104_1', fromStatusId: null, toStatusId: 'overhauling', changedAt: '2026-09-20T09:00:00Z' },
      { id: 'sh_104_2', fromStatusId: 'overhauling', toStatusId: 'ready', changedAt: '2026-10-15T16:00:00Z' },
      {
        id: 'sh_104_3',
        fromStatusId: 'ready',
        toStatusId: 'sold',
        changedAt: '2026-11-01T17:30:00Z',
        salePrice: 1720000000,
        buyerName: 'صنایع چوب آرتا دکور',
        saleDate: '2026-11-01',
      },
    ],
    soldInfo: {
      price: 1720000000,
      buyer: 'صنایع چوب آرتا دکور',
      date: '2026-11-01',
    },
    notes: 'نصب و راه‌اندازی در کارخانه مشتری در شهرک صنعتی شمس‌آباد انجام شد.',
    createdAt: '2026-09-20T09:00:00Z',
    updatedAt: '2026-11-01T17:30:00Z',
  },
];

export const DEMO_CUSTOMERS: CustomerLead[] = [
  {
    id: 'cust_1',
    name: 'مهندس امیرحسین فرهادی',
    phone: '09123489012',
    company: 'کارگاه مدرن کابینت البرز',
    city: 'کرج',
    interestedMachineIds: ['rcg_m_101', 'rcg_m_103'],
    status: 'negotiating',
    nextFollowUp: '2026-12-05',
    notes: 'نیاز به بازدید حضوری برای CNC هوماگ دارند. پیش‌فاکتور اولیه ارسال شد.',
    createdAt: '2026-11-22T10:00:00Z',
  },
  {
    id: 'cust_2',
    name: 'حسین طاهری',
    phone: '09131145588',
    company: 'دکوراسیون چوب نقش جهان',
    city: 'اصفهان',
    interestedMachineIds: ['rcg_m_102'],
    status: 'quoted',
    nextFollowUp: '2026-12-03',
    notes: 'درخواست شرایط اقساط ۴۰٪ نقد و مابقی طی ۳ فقره چک صیادی برای دورکن Altendorf.',
    createdAt: '2026-11-26T14:20:00Z',
  },
];

export const DEMO_REMINDERS: MaintenanceReminder[] = [
  {
    id: 'rem_1',
    machineId: 'rcg_m_103',
    title: 'تست حرارتی دیگ چسب و تنظیم غلطک‌های فشار',
    dueDate: '2026-12-04',
    completed: false,
    priority: 'high',
    notes: 'دمای ۱۸۵ درجه سانتی‌گراد به مدت ۲ ساعت تست شود.',
  },
  {
    id: 'rem_2',
    machineId: 'rcg_m_101',
    title: 'گریس‌کاری نهایی ریل‌ها پیش از ارسال',
    dueDate: '2026-12-07',
    completed: false,
    priority: 'medium',
  },
];

export const DEMO_ACTIVITY: ActivityLogEntry[] = [
  {
    id: 'act_1',
    machineId: 'rcg_m_103',
    machineModel: 'SCM Olimpic K360',
    action: 'ثبت گزارش اورهال',
    details: 'دمونتاژ و تمیزکاری دیگ چسب تفلون ثبت شد (هزینه ۱۹.۵ میلیون تومان)',
    timestamp: '2026-11-27T16:40:00Z',
    user: 'مدیریت کارگاه RCG',
  },
  {
    id: 'act_2',
    machineId: 'rcg_m_102',
    machineModel: 'Altendorf F45 ProDrive',
    action: 'تغییر وضعیت به آماده فروش',
    details: 'دستگاه پس از تعویض بلبرینگ و تست برش به نمایشگاه منتقل شد',
    timestamp: '2026-11-18T14:00:00Z',
    user: 'مدیریت کارگاه RCG',
  },
  {
    id: 'act_3',
    machineId: 'rcg_m_104',
    machineModel: 'Biesse Rover A 1224',
    action: 'فروش موفق دستگاه',
    details: 'فروخته شده به صنایع چوب آرتا دکور',
    timestamp: '2026-11-01T17:30:00Z',
    user: 'مدیریت کارگاه RCG',
  },
];
