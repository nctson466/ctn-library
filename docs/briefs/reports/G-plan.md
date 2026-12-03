# Plan Brief G [S2-1] – Khởi tạo dự án và khung Apps Script

## 1. Hiểu bài toán và các điểm làm rõ

### Hiểu bài toán
Khởi tạo lại từ đầu repo Kho tài nguyên CTN theo kiến trúc Google Drive + Google Sheet + Apps Script (TypeScript strict, esbuild, Vitest, ESLint, Prettier). Công việc gồm: tạo bộ hàm logic thuần dùng chung trong `src/shared/` theo đặc tả `docs/briefs/brief-d-test-cases.md`, dựng quy trình build và khung `apps-script/` (`onOpen`, `setupSheet`, `doGet` + trang web tạm), cùng `README.md` hướng dẫn chủ dự án tạo Sheet và đẩy code bằng `clasp`.

### Các điểm brief chưa nêu chi tiết và phương án mặc định
1. **Tiêu đề cột cho 3 tab `Trùng lặp`, `Nhật ký`, `Cấu hình`**:
   - `Danh mục` (12 cột theo mục 4 `AGENTS.md`): `Drive ID`, `Tên`, `Loại`, `Thư mục`, `Tag tự động`, `Tag thêm`, `Kích thước (MB)`, `MD5`, `Sửa lần cuối`, `Trạng thái`, `Lần quét`, `Link`.
   - `Trùng lặp`: `Nhóm MD5`, `Kích thước (MB)`, `Số bản`, `Dung lượng dư (MB)`, `Drive ID`, `Tên`, `Thư mục`, `Link`.
   - `Nhật ký` (khớp Brief H): `Bắt đầu`, `Kết thúc`, `Số thư mục`, `Thêm`, `Sửa`, `Đánh dấu xóa`, `Cảnh báo`.
   - `Cấu hình`: `Khóa`, `Giá trị`, `Ghi chú` — điền sẵn 4 khóa mặc định nếu chưa có (`ROOT_FOLDER_ID` = `""`, `DELETE_THRESHOLD_PERCENT` = `20`, `DELETE_THRESHOLD_COUNT` = `200`, `ALERT_EMAIL` = `""`); chạy lại `setupSheet()` chỉ bổ sung khóa còn thiếu, không ghi đè giá trị đã nhập.
2. **Bảo vệ cột và tính idempotent của `setupSheet()`**:
   - Tab `Danh mục`: bảo vệ toàn sheet (`sheet.protect()`), mở riêng cột `Tag thêm` (`setUnprotectedRanges`), gỡ mọi editor khác để chỉ chủ sở hữu sửa được các cột còn lại.
   - 3 tab còn lại: bảo vệ toàn sheet cho chủ sở hữu.
   - Khi chạy lại `setupSheet()`: giữ nguyên dữ liệu dòng hiện có, chỉ tạo tab/tiêu đề còn thiếu và cập nhật lại protection có mô tả định danh của CTN (không tạo trùng protection).
3. **Danh sách hàm toàn cục trong `apps-script/build.mjs` ở Brief G**:
   - Export và tạo wrapper toàn cục cho 3 hàm có trong Brief G: `onOpen`, `setupSheet`, `doGet`. Các hàm đồng bộ và web (`syncLibrary`, `syncLibraryConfirmMassDelete`, `continueSync`, `installHourlyTrigger`, `getCatalog`) sẽ bổ sung lần lượt ở Brief H và I.
4. **Đuôi file mở rộng cho `kindFromName`**:
   - Khớp mọi ví dụ trong `brief-d-test-cases.md` và các đuôi phổ biến cùng nhóm (không phân biệt hoa/thường):
     - `image`: `jpg`, `jpeg`, `png`, `gif`, `webp`, `bmp`, `jfif`, `heic`, `svg`, `tif`, `tiff`
     - `audio`: `mp3`, `wav`, `m4a`, `flac`, `ogg`, `aac`, `wma`
     - `video`: `mp4`, `mov`, `avi`, `mkv`, `webm`, `wmv`, `m4v`, `3gp`
     - `pdf`: `pdf`
     - `doc`: `doc`, `docx`, `ppt`, `pptx`, `xls`, `xlsx`, `txt`, `rtf`, `odt`, `ods`, `odp`, `csv`, `md`
     - `other`: các đuôi còn lại (như `mscz`) hoặc file không có đuôi.
5. **Quy tắc `isIgnoredFile`**:
   - Nhận tên file hoặc đường dẫn đầy đủ (tự tách tên file sau `/` hoặc `\`), so sánh không phân biệt hoa/thường: bỏ qua `desktop.ini`, `thumbs.db`, `folder.jpg`, `albumartsmall.jpg`, `.ds_store` và mọi tên kết thúc bằng `.ctn-partial`.

## 2. Danh sách file tạo / sửa / xóa

### Đã thực hiện (Bước 1 Brief G)
- Tạo `.gitignore` (`node_modules/`, `apps-script/dist/`, `.clasp.json`, `.clasprc.json`, `.dev.vars`, `*.log`, `coverage/`).
- `git init -b main`, commit đầu tiên `docs: project brief and agent rules` gồm `.gitignore`, `AGENTS.md`, `.agents/`, `docs/`.
- Tạo nhánh `feat/s2-1-setup` từ `main`.

### Sẽ tạo mới (sau khi PM duyệt)
- **Cấu hình dự án**:
  - `.node-version` (`24`)
  - `package.json`, `package-lock.json`
  - `tsconfig.json`, `eslint.config.mjs`, `.prettierrc`, `.prettierignore`, `vitest.config.ts`
  - `.clasp.json.example`
  - `README.md`
- **Logic thuần dùng chung (`src/shared/`)**:
  - `src/shared/normalize.ts`
  - `src/shared/files.ts`
  - `src/shared/tagging.ts`
  - `src/shared/search.ts`
  - `src/shared/index.ts`
  - `src/shared/__tests__/normalize.test.ts`
  - `src/shared/__tests__/files.test.ts`
  - `src/shared/__tests__/tagging.test.ts`
  - `src/shared/__tests__/search.test.ts`
- **Khung Apps Script (`apps-script/`)**:
  - `apps-script/appsscript.json`
  - `apps-script/build.mjs`
  - `apps-script/src/types/drive.d.ts`
  - `apps-script/src/sheet/schema.ts`
  - `apps-script/src/sheet/setup.ts`
  - `apps-script/src/web/index.html`
  - `apps-script/src/web/client.ts`
  - `apps-script/src/main.ts`
  - `apps-script/__tests__/schema.test.ts`
  - `apps-script/__tests__/build.test.ts`
- **Báo cáo**:
  - `docs/briefs/reports/G-plan.md` (file này)
  - `docs/briefs/reports/G-report.md` (sau khi hoàn thành)

### Không xóa file nào
Giữ nguyên toàn bộ `docs/` và `.agents/`.

## 3. Thiết kế chính

### Cấu trúc dữ liệu
- `FileKind = 'image' | 'audio' | 'video' | 'pdf' | 'doc' | 'other'`
- `SearchableRecord`:
  ```ts
  export interface SearchableRecord {
    name: string;
    folder: string;
    autoTags?: string;
    manualTags?: string;
  }
  ```
- `SheetTabSpec`: mô tả thuần cho mỗi tab (`name`, `headers`, `unprotectedHeader?`, `defaultRows?`) trong `apps-script/src/sheet/schema.ts`, giúp tách hoàn toàn cấu trúc khỏi API Google để dễ test và tái sử dụng ở Brief H/I.

### Thuật toán trong `src/shared/`
- **`normalize(text)`**: `text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[đĐ]/g, 'd').toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim()`. Đảm bảo chuỗi NFC và NFD cho kết quả giống hệt nhau.
- **`tagsFromPath(path)`**:
  1. Chuyển đầu vào về NFC, tách theo `/[\\/]+/`, bỏ đoạn rỗng. Nếu `segments.length <= 1` → trả `[]`.
  2. Tách `fileName` (đoạn cuối) và `folders` (các đoạn còn lại).
  3. **Quy tắc 5 (thư mục "một bài" ở cuối)**: lấy tập từ của `stripNumberPrefix(lastFolder)` sau `normalize` và tập từ của `stripNumberPrefix(removeExtension(fileName))` sau `normalize`. Nếu thư mục cuối có ít nhất 1 từ và mọi từ đều nằm trong tập từ của tên file → loại thư mục cuối.
  4. **Quy tắc 2 & 3**: với mỗi thư mục còn lại, bỏ tiền tố 1–3 chữ số kèm dấu phân tách (`/^\d{1,3}[.)\-_\s]+(.+)$/`). Không đụng số 4 chữ số (`2026`) hay ngoặc đầu chuỗi (`[24.05.2026] ...`).
  5. **Quy tắc 4**: bỏ thư mục có `normalize(tag)` là `cu` hoặc khớp `/^new folder( \d+)?$/`.
  6. **Quy tắc 6**: khử trùng theo `normalize(tag)`, giữ nguyên cách viết (NFC) của lần gặp đầu tiên.
- **`matchesQuery(record, query)`**:
  - Chuẩn hóa và tách `query` thành mảng `queryTokens`. Nếu rỗng → `true`.
  - Gom tất cả các từ sau `normalize` từ `name`, `folder`, `autoTags`, `manualTags` thành danh sách `haystackTokens`.
  - Trả `true` khi và chỉ khi mọi `qt` trong `queryTokens` có ít nhất một `ht` trong `haystackTokens` thỏa `ht.startsWith(qt)`.

### Build pipeline & giới hạn Apps Script
- **`apps-script/build.mjs`** dùng `esbuild`:
  1. Server: `apps-script/src/main.ts` → `format: 'iife'`, `globalName: '__CTN'`, `target: 'es2019'`, `bundle: true`, nối footer khai báo hàm toàn cục (`function onOpen(e)`, `function setupSheet()`, `function doGet(e)`) → `apps-script/dist/Code.js`.
  2. Client: `apps-script/src/web/client.ts` → `format: 'iife'`, `target: 'es2019'`, `bundle: true`, chèn vào chỗ `<!-- CLIENT_JS -->` (và CSS vào `<!-- CLIENT_CSS -->`) trong `apps-script/src/web/index.html` → `apps-script/dist/index.html`.
  3. Copy `apps-script/appsscript.json` → `apps-script/dist/appsscript.json`.
- **Giới hạn nền tảng đã tính tới**:
  - Không dùng `import`/`export` trong output, không dùng API Node trong mã Apps Script.
  - `setupSheet()` lưu `SPREADSHEET_ID` vào `PropertiesService.getScriptProperties()` để `doGet()` / web app dùng `SpreadsheetApp.openById(id)` vì web không có active spreadsheet.
  - Ghi Sheet theo lô (`setValues` một lần cho dòng tiêu đề và cấu hình mặc định), tìm vị trí cột `Tag thêm` theo tên tiêu đề.
  - `appsscript.json` chỉ khai báo đúng 6 OAuth scopes tối thiểu theo skill `ctn-apps-script` mục 8 (không thêm scope mới).
  - Cài đặt bộ dependency tương thích sạch với cả npm 10 và npm 11 (`eslint` 9, `typescript-eslint` 8, `vitest` 3, `esbuild`, `prettier`, `typescript`, `@types/google-apps-script`) không cần `--legacy-peer-deps`.

## 4. Kế hoạch test

| Tiêu chí nghiệm thu | Test / lệnh kiểm chứng |
|---|---|
| `npm ci` sạch (npm 10 & 11) | Chạy `npm ci` kiểm tra không lỗi, không cần `--legacy-peer-deps` |
| `npm run check` qua | Chạy `typecheck` + `lint` + `format:check` + `test` |
| Số test ≥ số dòng các bảng trong `brief-d-test-cases.md` (24 + 7 + 9 = 40 dòng) | `normalize.test.ts` (≥ 7 case), `tagging.test.ts` (≥ 24 case, đủ 24 dòng bảng + NFD + Windows `\`), `files.test.ts` (≥ 17 case bao phủ toàn bộ 9 dòng bảng), `search.test.ts` (không dấu, tiền tố, đa trường, Tag thêm) |
| `npm run gas:build` ra đủ file và hàm toàn cục | `apps-script/__tests__/build.test.ts`: chạy `build.mjs`, kiểm tra `dist/Code.js` chứa `function onOpen(`, `function setupSheet(`, `function doGet(`, tồn tại `dist/index.html` và `dist/appsscript.json` hợp lệ |
| Cấu trúc 4 tab đúng cột, mở cột `Tag thêm` | `apps-script/__tests__/schema.test.ts` + kiểm tra thủ công trên Sheet thật của chủ dự án |

## 5. Phần chủ dự án phải tự làm (sau khi duyệt và code xong)

1. Bật Google Apps Script API tại https://script.google.com/home/usersettings.
2. Cài `clasp` (nếu chưa cài):
   ```powershell
   npm i -g @google/clasp
   ```
3. Đăng nhập tài khoản Google chủ dự án:
   ```powershell
   clasp login
   ```
4. Tạo Google Sheet và dự án Apps Script gắn kèm:
   ```powershell
   clasp create --type sheets --title "CTN – Danh mục" --rootDir apps-script/dist
   ```
   (Nếu `.clasp.json` được tạo trong thư mục khác hoặc thiếu `rootDir`, chỉnh theo `.clasp.json.example`.)
5. Build và đẩy code lên Apps Script:
   ```powershell
   npm run gas:push
   ```
6. Mở Google Sheet vừa tạo → tải lại trang → vào menu **CTN** → bấm **Tạo cấu trúc Sheet** → cấp quyền → kiểm tra đủ 4 tab (`Danh mục`, `Trùng lặp`, `Nhật ký`, `Cấu hình`) đúng cột, thử gõ dữ liệu mẫu rồi chạy **Tạo cấu trúc Sheet** lần 2 để xác nhận không mất dữ liệu.
