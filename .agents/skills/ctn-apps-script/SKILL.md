---
name: ctn-apps-script
description: Cách viết, build, test và deploy phần Google Apps Script (đồng bộ Drive → Sheet, web tìm kiếm) của dự án CTN. Dùng khi sửa bất cứ thứ gì trong apps-script/ hoặc khi brief nhắc tới Sheet, clasp, HtmlService, trigger.
---

# Apps Script trong dự án CTN

## 1. Build: TypeScript → một file Code.js + index.html

Apps Script không có `import`/`export`. Mọi hàm mà Sheet, trigger hay web gọi tới phải là **hàm toàn cục khai báo
bằng `function`** trong file cuối cùng.

- `apps-script/build.mjs` dùng esbuild 2 lần:
  1. Server: entry `apps-script/src/main.ts` → `format: 'iife'`, `globalName: '__CTN'`, `target: 'es2019'`,
     `bundle: true`. Sau đó **nối thêm footer** sinh tự động từ một danh sách cố định, ví dụ
     `function onOpen(e) { return __CTN.onOpen(e); }`. Danh sách hàm toàn cục hiện có:
     `onOpen, doGet, setupSheet, syncLibrary, syncLibraryConfirmMassDelete, continueSync, installHourlyTrigger, getCatalog`.
     Thêm hàm mới thì thêm vào danh sách **và** export từ `main.ts`. Có test kiểm tra `dist/Code.js` chứa đủ
     `function <tên>(`.
  2. Client: entry `apps-script/src/web/client.ts` → `format: 'iife'`, rồi chèn mã JS và CSS vào chỗ
     `<!-- CLIENT_JS -->` / `<!-- CLIENT_CSS -->` của `apps-script/src/web/index.html`, ghi `dist/index.html`.
- Copy `apps-script/appsscript.json` vào `dist/`. `clasp` chỉ đẩy thư mục `dist/` (`rootDir`).
- `src/shared/*` được bundle vào cả server lẫn client (bỏ dấu, gán tag, phân loại file dùng chung, có test).

## 2. Không có trong Apps Script

Không có `fetch` (dùng `UrlFetchApp`), không có `setTimeout`/`setInterval`, không có `process`, `Buffer`, `node:*`.
`console.log` ghi vào Executions log. Thời gian: `Utilities.formatDate(d, 'Asia/Ho_Chi_Minh', 'yyyy-MM-dd HH:mm')`.

## 3. Giới hạn nền tảng (tài khoản gmail thường)

Số liệu theo trang Quotas của Apps Script; nếu thiết kế phụ thuộc sát vào con số nào thì kiểm tra lại tại
https://developers.google.com/apps-script/guides/services/quotas và ghi vào plan.

| Giới hạn | Giá trị | Hệ quả thiết kế |
|---|---|---|
| Thời gian một lần chạy | 6 phút | Tự dừng ở ~4,5 phút, lưu tiến độ, hẹn trigger chạy tiếp |
| Tổng thời gian trigger mỗi ngày | khoảng 90 phút | Đồng bộ hằng giờ phải nhanh; quét kho đầy đủ có thể giãn ra |
| PropertiesService | ~9 KB mỗi giá trị, ~500 KB tổng | Chỉ lưu trạng thái nhỏ (runId, con trỏ); **dữ liệu quét lưu ở tab ẩn `_scan`** |
| CacheService | ~100 KB mỗi giá trị, tối đa 6 giờ | Danh mục lớn phải chia nhiều khóa (`catalog:<ver>:<i>`) |
| Trigger theo thời gian mỗi script | ~20 | Xóa trigger "chạy tiếp" cũ trước khi tạo cái mới |
| Ô trong một spreadsheet | 10 triệu | 20.000 file × 12 cột = 240.000 ô, thoải mái |

## 4. Đọc Drive

Dùng **Advanced Drive Service v3** (`Drive.Files.list`), không dùng `DriveApp` để duyệt kho lớn:

```ts
const res = Drive.Files.list({
  q: `'${folderId}' in parents and trashed = false`,
  pageSize: 1000,
  pageToken,
  fields: 'nextPageToken, files(id,name,mimeType,size,md5Checksum,modifiedTime)',
});
```

Thư mục: `mimeType === 'application/vnd.google-apps.folder'`. File Google Docs/Slides/Sheets gốc không có `size`,
`md5Checksum`. Script chỉ **đọc** Drive: không gọi `update`, `delete`, `create`, đổi quyền.
Khai báo kiểu tối thiểu cho phần Drive dùng tới trong `apps-script/src/types/drive.d.ts`, không phụ thuộc typing v2.

## 5. Đọc / ghi Sheet

- Đọc một lần: `sheet.getDataRange().getValues()`, xử lý trong bộ nhớ, ghi một lần bằng `setValues`.
  Không gọi `getRange`/`getValue` trong vòng lặp.
- **Không bao giờ ghi vào cột "Tag thêm"**, kể cả ghi lại giá trị cũ: người dùng có thể đang gõ trong lúc đồng bộ.
  Ghi thành **hai khối cột** (các cột trước và các cột sau "Tag thêm"); dòng mới thêm ở cuối với ô "Tag thêm" để trống.
- Vị trí cột tìm theo **tên tiêu đề** ở dòng 1, không hard-code chỉ số.
- Trong `doGet`/`getCatalog` (web), `SpreadsheetApp.getActiveSpreadsheet()` trả `null`. Dùng
  `SpreadsheetApp.openById(id)` với ID lưu trong Script Properties lúc `setupSheet`.
- Bảo vệ: `sheet.protect()` + `setUnprotectedRanges([cột Tag thêm])`, `removeEditors` mọi người trừ chủ sở hữu.

## 6. Chạy dài, trigger, khóa

```ts
const lock = LockService.getScriptLock();
if (!lock.tryLock(0)) return;            // đang có lượt khác chạy
try {
  const deadline = Date.now() + 270_000; // 4,5 phút
  // ... làm từng phần, kiểm tra Date.now() > deadline thì lưu tiến độ và hẹn chạy tiếp:
  ScriptApp.newTrigger('continueSync').timeBased().after(60_000).create();
} finally { lock.releaseLock(); }
```

Trigger hằng giờ: `ScriptApp.newTrigger('syncLibrary').timeBased().everyHours(1).create()`; kiểm tra
`ScriptApp.getProjectTriggers()` để không tạo trùng.

## 7. Web (HtmlService)

- `doGet()` → `HtmlService.createHtmlOutputFromFile('index').setTitle('Kho tài nguyên CTN')
  .addMetaTag('viewport', 'width=device-width, initial-scale=1')`.
- Client gọi server bằng `google.script.run.withSuccessHandler(fn).withFailureHandler(fn).getCatalog()` (bất đồng bộ).
- Trả dữ liệu gọn (mảng của mảng, không lặp tên khóa). Nếu danh mục lớn làm chậm, chia `getCatalogChunk(i)`.
- Link: mở `https://drive.google.com/file/d/<id>/view`, tải `https://drive.google.com/uc?export=download&id=<id>`,
  luôn `target="_blank" rel="noopener"`.

## 8. Manifest `appsscript.json`

```json
{
  "timeZone": "Asia/Ho_Chi_Minh",
  "runtimeVersion": "V8",
  "exceptionLogging": "STACKDRIVER",
  "dependencies": { "enabledAdvancedServices": [{ "userSymbol": "Drive", "serviceId": "drive", "version": "v3" }] },
  "webapp": { "executeAs": "USER_DEPLOYING", "access": "ANYONE" },
  "oauthScopes": [
    "https://www.googleapis.com/auth/drive.readonly",
    "https://www.googleapis.com/auth/spreadsheets",
    "https://www.googleapis.com/auth/script.container.ui",
    "https://www.googleapis.com/auth/script.scriptapp",
    "https://www.googleapis.com/auth/script.send_mail",
    "https://www.googleapis.com/auth/userinfo.email"
  ]
}
```

Thêm scope mới phải ghi lý do trong plan (chủ dự án sẽ phải cấp quyền lại).

## 9. Test

- Logic thuần (gộp danh mục, ngưỡng an toàn, đường dẫn → tag, tìm kiếm, chia khối cache) nằm trong module không gọi
  API Google, test bằng Vitest với mảng dữ liệu giả.
- Lớp gọi Google (`SpreadsheetApp`, `Drive`, `ScriptApp`) mỏng, nhận vào/trả ra dữ liệu thuần.
- Có test build: chạy `build.mjs`, kiểm tra `dist/Code.js` có đủ hàm toàn cục và `dist/index.html` có mã client.

## 10. Deploy

Chủ dự án tự chạy (agent viết lệnh vào report, không tự chạy):
- Lần đầu: `clasp login`; `clasp create --type sheets --title "CTN – Danh mục" --rootDir apps-script/dist`.
- Mỗi lần cập nhật: `npm run gas:push` (build + `clasp push -f`).
- Web: lần đầu `clasp deploy --description "v1"`, ghi lại deploymentId vào README.
  Các lần sau **luôn** `clasp deploy --deploymentId <id> --description "vN"` để **giữ nguyên link web**
  (deploy mới không có `--deploymentId` sẽ tạo link mới).
