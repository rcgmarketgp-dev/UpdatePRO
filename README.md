# RCG Machine Manager | مدیریت دستگاه‌های RCG

سامانه جامع مدیریت موجودی، مراحل اورهال، گالری تصاویر و فروش ماشین‌آلات صنعتی برش چوب و MDF (CNC روتر، اره دورکن، لبه چسبان و ...) ویژه **گروه صنعتی RCG**.

---

## معماری سیستم و ساختار پوشه‌ها

```text
src/
├── components/
│   ├── common/        # DriveImage، ConfirmModal، ConflictModal، SoldInfoModal، ToastContainer، PWAInstallButton
│   ├── layout/        # AppShell با پشتیبانی از ۴ چیدمان قابل تعویض و منوی RTL
│   ├── machines/      # MachineFormModal، BeforeAfterSlider، PhotoLightbox، QRLabelModal
│   ├── import/        # ExcelImportModal (ورود گروهی .xlsx / .xls / .csv)
│   └── share/         # ShareWizardModal (۴ مرحله) و PublicShareView
├── pages/             # DashboardPage، MachinesListPage، MachineProfilePage، FieldManagerPage، CRMPage، CalculatorComparePage، CalendarRemindersPage، TrashPage، SettingsPage
├── services/          # googleAuth، sheetsService، driveService، excelService، shareService، backupService، offlineDb
├── hooks/             # usePWAInstall، useOnlineStatus
├── store/             # useAppStore (Zustand + همگام‌سازی زنده و صف آفلاین IndexedDB)
├── types/             # تعاریف کامل TypeScript
└── utils/             # تبدیل دقیق تاریخ شمسی/میلادی (jalali.ts)، فشرده‌سازی تصویر، داده‌های نمونه
```

---

## مدل داده‌ها در گوگل شیت (`RCG Machines`)

* نام اسپردشیت پیش‌فرض: **`RCG Machines`** با شیت **`Machines`**
* هر ردیف نماینده یک دستگاه صنعتی است.
* ستون‌های سیستمی (`__id`، `__statusId`، `__coverPhotoId`، `__driveFolderId`، `__beforeFolderId`، `__afterFolderId`، `__docsFolderId`، `__updatedAt`، `__photosJson`، `__overhaulLogsJson`، `__documentsJson`، `__statusHistoryJson`، `__soldInfoJson`، `__publicShareJson`، `__isDeleted`) به صورت خودکار در کنار ستون‌های پویای تعریف‌شده در **مدیریت ستون‌ها** همگام‌سازی می‌شوند.
* تغییر ترتیب، افزودن یا تغییر نام فیلدها در صفحه «مدیریت ستون‌ها» سرستون‌های گوگل شیت را به طور خودکار بروزرسانی می‌کند.

## ساختار پوشه‌بندی در گوگل درایو (`RCGapp`)

```text
RCGapp/
├── Backups/                       # نسخه‌های پشتیبان JSON با تاریخ
└── <Model Name> [-(id)]/          # پوشه اختصاصی هر دستگاه (با جلوگیری از تداخل نام تکراری)
    ├── قبل از اورهال/             # تصاویر قبل از بازسازی
    ├── بعد از اورهال/             # تصاویر پس از بازسازی و نمایشگاه
    └── اسناد و مدارک/             # PDF کاتالوگ‌ها، برگه‌های تست و فاکتورها
```

---

## راهنمای راه‌اندازی در Google Cloud Console

این برنامه از احراز هویت سمت کلاینت (**Firebase Auth + Google OAuth 2.0**) و فراخوانی مستقیم **Google Sheets API v4** و **Google Drive API v3** استفاده می‌کند:

1. به [Google Cloud Console](https://console.cloud.google.com/) بروید و پروژه خود را انتخاب کنید.
2. از بخش **APIs & Services → Library** دو سرویس زیر را فعال (Enable) نمایید:
   * **Google Sheets API**
   * **Google Drive API**
3. در بخش **OAuth consent screen** اطلاعات برنامه و دسترسی‌های (Scopes) زیر را اضافه کنید:
   * `https://www.googleapis.com/auth/spreadsheets`
   * `https://www.googleapis.com/auth/drive`
   * `https://www.googleapis.com/auth/userinfo.profile`
   * `https://www.googleapis.com/auth/userinfo.email`
4. در بخش **Credentials → Create Credentials → OAuth client ID** یک کلاینت از نوع **Web application** بسازید و آدرس دامنه اجرا (`Authorized JavaScript origins`) را ثبت کنید.
5. شناسه کلاینت در `firebase-applet-config.json` (یا متغیر محیطی `VITE_GOOGLE_CLIENT_ID`) قرار می‌گیرد.

---

## اجرا و ساخت نسخه تولید

```bash
npm install
npm run dev      # اجرای محیط توسعه روی پورت 3000
npm run build    # ساخت خروجی نهایی PWA در پوشه dist
```
