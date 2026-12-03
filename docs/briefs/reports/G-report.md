# Báo cáo Brief G [S2-1] – Khởi tạo dự án và khung Apps Script

Nhánh làm việc: `feat/s2-1-setup` (từ `main`, chưa merge).

## 1. Đã làm gì (danh sách commit)

- `75d4d6e` *(trên `main`)* `docs: project brief and agent rules` – Khởi tạo git (`main`), `.gitignore`, commit bộ tài liệu gốc.
- `1249e06` `docs: add implementation plan for brief G` – Ghi plan `docs/briefs/reports/G-plan.md`.
- `4902ddd` `chore: add project config, toolchain, and lockfile` – `.node-version` (24), `package.json`, `package-lock.json`, `tsconfig.json` (strict), `eslint.config.mjs`, `.prettierrc`, `.prettierignore` (bỏ qua `docs/`, `.agents/`, `AGENTS.md`), `vitest.config.ts`, `.clasp.json.example`.
- `ee5033e` `feat: implement shared normalize, files, tagging, and indexed search` – Logic thuần trong `src/shared/` (`normalize`, `kindFromName`, `isIgnoredFile`, `tagsFromPath`, `toSearchText`, `parseQuery`, `matchesTokens`, `matchesQuery`).
- `e0e22ef` `test: add unit tests and benchmark for shared modules` – 61 unit test cho `src/shared/` (bao phủ toàn bộ bảng `brief-d-test-cases.md` + benchmark 20.000 dòng).
- `493d488` `feat: add apps-script scaffold, sheet setup, and build/push pipeline` – `apps-script/appsscript.json`, `build.mjs`, `push.mjs`, `drive.d.ts`, `schema.ts` (có `reconcileHeaders`, `findMissingConfigRows`), `setup.ts` (`setupSheet` idempotent, lưu `SPREADSHEET_ID`, bảo vệ mọi cột trừ `Tag thêm`), `main.ts` (`onOpen`, `setupSheet`, `doGet`), trang web tạm `web/index.html` + `web/client.ts`.
- `71aa2ef` `test: add schema reconciliation and apps-script build tests` – 9 test kiểm tra schema 4 tab, logic so sánh tiêu đề `reconcileHeaders`, `findMissingConfigRows`, và test build ra `dist/Code.js`, `dist/index.html`, `dist/appsscript.json`.
- `43c98d5` `docs: add project README for setup and deployment` – Hướng dẫn đầy đủ cho chủ dự án cài đặt, tạo Sheet, đẩy code, chia sẻ quyền và deploy giữ link.

## 2. Tiêu chí nghiệm thu & điểm bắt buộc từ PM review

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| `npm ci` sạch (không dùng `--legacy-peer-deps`) | Đạt | Chạy `npm ci` trên Node v24.16.0 / npm 11.13.0: thành công trong ~4 giây, không xung đột peerDependencies |
| `npm run check` qua (`typecheck` + `lint` + `format:check` + `test`) | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run` đều qua 100% |
| Tổng số test ≥ số dòng bảng `brief-d-test-cases.md` (40 dòng) | Đạt | **70 test** trên 6 file test (gồm đủ 24 ca `tagsFromPath`, 7 ca `normalize`, đủ 9 dòng bảng `files`, 6 ca `search`, 8 ca `schema`, 1 ca `build`) |
| `npm run gas:build` ra `dist/Code.js`, `dist/index.html`, `dist/appsscript.json` | Đạt | `apps-script/__tests__/build.test.ts` + chạy `npm run gas:build`: `dist/Code.js` có đủ `function onOpen(`, `function setupSheet(`, `function doGet(`; có `dist/index.html` đã chèn client JS và `dist/appsscript.json` hợp lệ |
| *[PM review #1]* Prettier không đụng tài liệu của PM | Đạt | `.prettierignore` bỏ qua `docs/`, `.agents/`, `AGENTS.md`; chạy `npm run format` không sửa file nào của PM |
| *[PM review #2]* Tìm kiếm tính trước chỉ mục (`toSearchText`, `parseQuery`, `matchesTokens`, `matchesQuery`) + đo 20.000 dòng < 100 ms | Đạt | `src/shared/__tests__/search.test.ts`: 20.000 bản ghi giả, query 2 từ (`rung chuong`) lọc mất **5,71 ms** (< 100 ms) |
| *[PM review #3]* `setupSheet()` giữ nguyên dòng 1 khi tiêu đề khác, chỉ thêm cột thiếu vào cuối và `console.warn` | Đạt | Cài đặt `reconcileHeaders` trong `apps-script/src/sheet/schema.ts` + 4 unit test trong `apps-script/__tests__/schema.test.ts` |
| *[PM review #4]* Ghi rõ trong `Cấu hình`: `ALERT_EMAIL` để trống dùng email chủ sở hữu | Đạt | Cột `Ghi chú` của `ALERT_EMAIL` ghi rõ `Session.getEffectiveUser().getEmail()`, có test kiểm tra trong `schema.test.ts` |
| *[PM review #5]* `gas:push` báo lỗi dễ hiểu nếu chưa có `.clasp.json` | Đạt | Chạy thử `npm run gas:push` khi chưa có `.clasp.json`: in hướng dẫn tiếng Việt từng bước (`clasp login`, `clasp create ...`) và thoát mã 1 |
| Chủ dự án làm theo README: menu CTN, 4 tab đúng cột, chạy lần 2 không mất dữ liệu | Chờ chủ dự án tự thử | Xem mục 3 bên dưới |

## 3. Các bước để chủ dự án tự thử

Làm lần lượt từng bước trong PowerShell tại thư mục dự án (`d:\Dev\AI\ctn-library`):

1. **Bật Apps Script API** (chỉ làm một lần):
   - Mở trình duyệt vào https://script.google.com/home/usersettings và bật **Google Apps Script API**.
2. **Cài và đăng nhập `clasp`** (nếu máy chưa cài `clasp`):
   ```powershell
   npm i -g @google/clasp
   clasp login
   ```
   Trình duyệt mở ra → chọn đúng tài khoản Google giữ kho CTN → bấm **Cho phép**.
3. **Tạo Google Sheet và dự án Apps Script mới**:
   ```powershell
   clasp create --type sheets --title "CTN – Danh mục" --rootDir apps-script/dist
   ```
   Kiểm tra file `.clasp.json` mới sinh ra có dòng `"rootDir": "apps-script/dist"` (nếu chưa có thì sửa lại giống `.clasp.json.example`).
4. **Build và đẩy code lên Apps Script**:
   ```powershell
   npm run gas:push
   ```
5. **Thử trên Google Sheet**:
   - Mở Google Drive, mở file Google Sheet tên **"CTN – Danh mục"** vừa tạo.
   - Chờ vài giây (hoặc bấm F5 tải lại trang) sẽ thấy menu **CTN** trên thanh menu.
   - Bấm **CTN → Tạo cấu trúc Sheet**. Lần đầu Google hỏi quyền → chọn tài khoản chủ dự án → **Nâng cao** → **Đi tới dự án** → **Cho phép**.
   - Kiểm tra 4 tab đã xuất hiện: `Danh mục` (12 cột), `Trùng lặp` (8 cột), `Nhật ký` (7 cột), `Cấu hình` (3 cột và 4 dòng mặc định).
   - Thử gõ một dòng dữ liệu mẫu vào dòng 2 của tab `Danh mục` (hoặc điền `ROOT_FOLDER_ID` vào tab `Cấu hình`), sau đó bấm **CTN → Tạo cấu trúc Sheet** lần nữa → xác nhận dữ liệu vừa gõ vẫn còn nguyên, không bị mất.

## 4. Quyết định kỹ thuật và lý do

- **So khớp tiền tố không cấp phát mảng trong `matchesTokens`**: vì `toSearchText` trả về chuỗi đã `normalize` (chỉ gồm `a-z`, `0-9` và dấu cách đơn), kiểm tra `searchText.startsWith(token) || searchText.includes(' ' + token)` tương đương chính xác với kiểm tra tiền tố từng từ nhưng không gọi `.split(' ')` trên từng bản ghi → lọc 20.000 bản ghi chỉ tốn ~5,7 ms.
- **Bảo vệ cột `Tag thêm` từ dòng 2 trở đi**: trên tab `Danh mục`, `setUnprotectedRanges` mở khóa từ dòng 2 đến cuối cột `Tag thêm`, giữ nguyên dòng 1 (tiêu đề) được bảo vệ để người chỉnh sửa tag không vô tình sửa tên cột tiêu đề.
- **Gắn tiền tố `CTN-PROTECT:` cho description của Sheet protection**: giúp `setupSheet()` khi chạy lại chỉ cập nhật lại protection do script tạo, tránh sinh trùng protection qua nhiều lần chạy và không ảnh hưởng protection khác chủ dự án tự tạo (nếu có).
- **Script `apps-script/push.mjs`**: chỉ kiểm tra `existsSync('.clasp.json')` (tuyệt đối không đọc/in nội dung file) để báo lỗi hướng dẫn tiếng Việt thân thiện trước khi gọi `clasp push -f`.

## 5. Rủi ro hoặc việc còn dở

- Chưa chạy kiểm thử trực tiếp trên Google Sheet thật (cần chủ dự án đăng nhập `clasp` và tự thử theo mục 3).
- `npm ci` hiện đã kiểm chứng trực tiếp trên môi trường máy (Node v24.16.0 / npm 11.13.0); bộ dependency dùng lockfileVersion 3 chuẩn và không có peer dependency xung đột nên tương thích với npm 10, tuy nhiên chưa chạy thử thực tế trên máy cài sẵn npm 10.
- Cảnh báo `npm audit` (3 lỗ hổng từ phụ thuộc phát triển của toolchain `eslint`/`vitest`, không chạy trên production hay Apps Script).
