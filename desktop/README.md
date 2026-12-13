# ERPNOW Desktop — نسخة أوفلاين لجهاز واحد، مستخدمين متعددين

Electron app. No network of any kind: the renderer is served from 127.0.0.1 (loopback)
and the sync hub is a JSON file in a machine-wide folder, so nothing leaves the PC.

## تشغيل للتطوير
```bash
npm install
npm start
```

## بناء نسخة ويندوز
```bash
# 64-bit (Electron 38 — Windows 10 1809+ / 11)
npx electron-builder --win nsis --x64

# 32-bit (Electron 22.3.27 — آخر نسخة فيها ia32)
npx electron-builder --win nsis --ia32 --config.electronVersion=22.3.27
```
الملفات بتطلع في `dist/`. البناء محتاج ويندوز أو لينكس/ماك بوقت كافي (الضغط بياخد دقايق على جهاز CPU واحد).

## المخزن المشترك
- ويندوز: `C:\ProgramData\ERPNOW\` — `branding.json` (الهوية) و `hub.json` (البيانات).
- أي مستخدم ويندوز على نفس الجهاز بيقرا نفس الملفين، فاللي يعمله واحد يلاقيه التاني.
- للتجربة على لينكس: `ERPNOW_SHARED_DIR=/path npm start`.

## الهوية (البراندنج)
شاشة «الهوية والبراندنج» (لأصحاب `user.manage`): اسم التطبيق، السطر تحته، الشعار (ملف)،
ثلاثة ألوان، نص زر الدخول، الوحدات الظاهرة، الصلاحيات الموجودة، ولوحة تحكم المستخدم الحالي.
تصدير/استيراد ملف الهوية من نفس الشاشة عبر نوافذ النظام.

## لوحات التحكم
كل مستخدم ليه لوحة لوحده: البداية من دوره (`ROLE_DASH` في `renderer/js/app.js`)،
وأي تعديل لمستخدم معيّن بيتحفظ في `branding.json` تحت `dashboards[code_name]` من غير ما يلمس الدور.

## الأكواد
`ERPN-<base32(17B payload || 64B ECDSA P-256)>` — 160 حرف. الـ payload فيه النظام، رقم المستخدم،
الدور، خريطة الصلاحيات، النطاق، وتاريخ الإصدار. **الصلاحية دائمة**: حقل الانتهاء = 0،
والتحقق بيرفض بس لو الحقل فيه تاريخ فعلاً وعدّى. الإلغاء = إصدار كود بديل، مش انتظار تاريخ.
