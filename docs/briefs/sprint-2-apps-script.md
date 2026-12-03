# Brief sprint 2 – Chuyển sang Google Sheet + Apps Script

Đọc AGENTS.md và docs/WORKFLOW.md trước mọi brief. Thứ tự: **G → H → I**. Sau đó: Brief J (script dọn kho
trên máy trước khi đẩy lên Drive) sẽ được PM viết riêng.

---

## Brief G · [S2-1] Khởi tạo dự án và khung Apps Script

### Bối cảnh
Repo làm lại từ đầu: thư mục hiện chỉ có AGENTS.md, docs/ và .agents/ (chưa có `.git`, chưa có code).

### Yêu cầu
1. **Khởi tạo:** `git init -b main`; `.gitignore` (node_modules, apps-script/dist, .clasp.json, .clasprc.json,
   .dev.vars, *.log, coverage). Commit đầu tiên chỉ gồm các file tài liệu có sẵn: `docs: project brief and agent rules`.
2. Nhánh `feat/s2-1-setup` từ `main`:
   - `package.json` (`"type": "module"`, Node ≥ 22), TypeScript strict, esbuild, Vitest, ESLint (typescript-eslint),
     Prettier, `@types/google-apps-script`. Script: `typecheck`, `lint`, `format:check`, `test`,
     `check` (= typecheck + lint + format:check + test), `gas:build`, `gas:push`, `gas:deploy`.
     `npm ci` phải chạy được với cả npm 10 và npm 11 (không dùng `--legacy-peer-deps`).
   - `.node-version` = 24.
3. **`src/shared/`** (logic thuần, không phụ thuộc Apps Script hay DOM), viết đúng đặc tả
   `docs/briefs/brief-d-test-cases.md`:
   - `normalize.ts`: bỏ dấu (kể cả đ/Đ), chữ thường, ký tự không phải chữ/số thành khoảng trắng, gộp khoảng trắng.
   - `tagging.ts`: `tagsFromPath(path)` theo 6 quy tắc.
   - `files.ts`: `kindFromName`, `isIgnoredFile`.
   - `search.ts`: `matchesQuery(record, query)` – mọi từ của query (đã normalize) phải là tiền tố của một từ trong
     tên / thư mục / tag.
   - Test: **mỗi dòng trong các bảng của brief-d-test-cases.md là ít nhất một test case**, cộng test cho search.
4. **`apps-script/`** theo mục 3 AGENTS.md và skill `ctn-apps-script`:
   - `build.mjs` ra `apps-script/dist/Code.js` (có hàm toàn cục), `dist/index.html` (trang tạm "Kho tài nguyên CTN"),
     `dist/appsscript.json` (theo skill mục 8). Có test kiểm tra kết quả build.
   - `.clasp.json.example` với `rootDir: "apps-script/dist"`.
   - `onOpen()` tạo menu **CTN** với mục "Tạo cấu trúc Sheet" → `setupSheet()` tạo 4 tab theo mục 4 AGENTS.md
     (tiêu đề in đậm, đóng băng dòng 1, bảo vệ mọi cột trừ "Tag thêm"), lưu ID spreadsheet vào Script Properties.
     Chạy lại `setupSheet` không làm mất dữ liệu đã có. `doGet()` trả trang tạm.
5. **README** cho chủ dự án: bật Apps Script API (script.google.com/home/usersettings), `npm i -g @google/clasp`,
   `clasp login`, `clasp create --type sheets --title "CTN – Danh mục" --rootDir apps-script/dist`, đổi tên
   `.clasp.json` nếu cần, `npm run gas:push`, mở Sheet → menu CTN → Tạo cấu trúc Sheet.

### Tiêu chí nghiệm thu
- [ ] `npm ci` sạch (npm 10 và 11); `npm run check` qua; số test ≥ số dòng trong các bảng của brief-d-test-cases.md
- [ ] `npm run gas:build` ra `dist/Code.js` có `function onOpen(`, `function setupSheet(`, `function doGet(`;
      có `dist/index.html`, `dist/appsscript.json`
- [ ] Chủ dự án làm theo README: Sheet có menu CTN, "Tạo cấu trúc Sheet" ra đủ 4 tab đúng cột; chạy lần 2 không mất dữ liệu

---

## Brief H · [S2-2] Đồng bộ Drive → Sheet

### Yêu cầu
1. `syncLibrary()` (chạy từ menu "Đồng bộ ngay" và trigger hằng giờ):
   - Duyệt đệ quy `CTN-Library` (ID trong tab Cấu hình) bằng `Drive.Files.list`
     (`q: "'<folder>' in parents and trashed = false"`, `pageSize: 1000`,
     `fields: nextPageToken, files(id,name,mimeType,size,md5Checksum,modifiedTime)`), dựng đường dẫn thư mục từ gốc.
   - **Lưu tiến độ:** sau ~4,5 phút lưu hàng đợi thư mục + dòng đã thu vào tab ẩn `_scan`, trạng thái nhỏ vào
     Script Properties, tạo trigger một lần `continueSync` sau 1 phút, rồi dừng. Lượt cuối mới gộp vào Danh mục.
   - Bỏ qua file theo `isIgnoredFile`; giữ Google Docs/Slides/Sheets gốc (kind = doc, không có md5).
2. **Gộp vào tab Danh mục** (logic thuần, có test): khóa theo Drive ID; cập nhật Tên, Loại, Thư mục, Tag tự động
   (`tagsFromPath`), Kích thước, MD5, Sửa lần cuối, Lần quét, Link; **không ghi vào cột Tag thêm** (ghi hai khối cột);
   file mới thêm cuối; file không còn thấy → Trạng thái "Đã xóa" (không xóa dòng); thấy lại → "Đang có".
3. **An toàn:** một lượt định đánh dấu xóa > 20% số file đang có hoặc > 200 file thì KHÔNG đánh dấu, ghi cảnh báo vào
   Nhật ký và gửi email chủ dự án. Lỗi API giữa chừng thì không gộp gì. Menu "Đồng bộ và chấp nhận xóa hàng loạt"
   để chủ dự án xác nhận.
4. Tab **Trùng lặp**: ghi lại mỗi lượt theo md5 + size.
5. Tab **Nhật ký**: mỗi lượt một dòng (bắt đầu, kết thúc, số thư mục, thêm, sửa, đánh dấu xóa, cảnh báo).
6. Menu "Cài lịch đồng bộ hằng giờ" (không tạo trigger trùng); `LockService` chống hai lượt chạy chồng.

### Tiêu chí nghiệm thu
- [ ] Test logic gộp: thêm / sửa / đánh dấu xóa / khôi phục / giữ nguyên Tag thêm / ngưỡng an toàn;
      đường dẫn & tag khớp bảng `brief-d-test-cases.md`
- [ ] Test lưu tiến độ: 20.000 file giả cắt thành nhiều lượt cho kết quả giống chạy một lượt
- [ ] Chủ dự án chạy với `CTN-Test`: số dòng "Đang có" = số file trên Drive (trừ file bỏ qua); gõ Tag thêm rồi đồng bộ
      lại vẫn còn; đổi tên thư mục → Tag tự động đổi; xóa một file → "Đã xóa"

---

## Brief I · [S2-3] Web tìm kiếm

### Yêu cầu
1. `doGet()` trả `index.html` (title "Kho tài nguyên CTN", meta viewport). Tiếng Việt, ưu tiên điện thoại 375 px.
2. `getCatalog()` trả danh mục gọn (chỉ dòng "Đang có", chỉ cột cần), cache bằng `CacheService` chia khối,
   làm mới sau mỗi lần đồng bộ. Mở Sheet bằng `openById` (web không có active spreadsheet).
3. Tìm kiếm trên trình duyệt bằng `normalize` của `src/shared`: gõ không dấu, gõ dở vẫn ra; mọi từ phải khớp
   (tiền tố) trong tên, thư mục, Tag tự động hoặc Tag thêm. Lọc theo Loại và Tag; duyệt theo thư mục.
4. Mỗi kết quả: biểu tượng theo loại (thử ảnh thu nhỏ `https://drive.google.com/thumbnail?id=<id>&sz=w320`, lỗi thì
   hiện biểu tượng), tên, thư mục, tag; nút **Mở** (Drive viewer, tab mới) và **Tải về**.
5. Hiệu năng với 20.000 dòng giả: mở lần đầu < 4 giây, mỗi lần gõ tìm < 100 ms.
6. Hướng dẫn ngắn khi người dùng chưa được chia sẻ quyền ("Bạn chưa có quyền xem kho, hãy liên hệ …").

### Tiêu chí nghiệm thu
- [ ] Test tìm kiếm (không dấu, gõ dở, lọc loại, lọc tag) và số đo với 20.000 dòng giả
- [ ] Chủ dự án deploy, mở trên điện thoại: tìm "rung chuong" ra file trong `RUNG CHUÔNG CHÙA`; bấm Mở nghe được mp3,
      xem được mp4, đọc được PDF; tài khoản chưa được chia sẻ thì Drive báo không có quyền
