# Plan Brief I [S2-3] – Web tìm kiếm

## 1. Hiểu bài toán và các điểm làm rõ

### Hiểu bài toán
Xây dựng trang web tìm kiếm cho Kho tài nguyên CTN phục vụ qua Google Apps Script `HtmlService` (tiếng Việt, ưu tiên màn hình điện thoại 375 px, HTML + CSS + TypeScript thuần, không dùng framework UI). Phía server cung cấp `getCatalog()` mở Sheet bằng `openById`, chỉ trả các dòng `"Đang có"` dưới dạng mảng gọn, cache bằng `CacheService` chia khối ≤ 90 KB và tự làm mới sau mỗi lần đồng bộ; phía trình duyệt dựng chỉ mục tìm kiếm một lần bằng `src/shared` để tìm không dấu, gõ dở (khớp tiền tố), lọc theo Loại/Tag, duyệt theo thư mục, mở/tải trực tiếp qua Google Drive, và đáp ứng hiệu năng với 20.000 dòng (< 4 giây khởi tạo, < 100 ms mỗi lần gõ).

### Các điểm chi tiết và phương án mặc định
1. **Dữ liệu gọn của `getCatalog()` & `CacheService` chia khối theo byte UTF-8**:
   - Chỉ gửi 7 trường cần thiết của các dòng `"Đang có"` dưới dạng mảng của mảng (tuple), không lặp tên khóa:
     `[id, name, kind, folder, autoTags, manualTags, sizeMB]`.
   - Link xem (`https://drive.google.com/file/d/<id>/view`), link tải (`https://drive.google.com/uc?export=download&id=<id>`), và link ảnh thu nhỏ (`https://drive.google.com/thumbnail?id=<id>&sz=w320`) được dựng trên trình duyệt từ `id` để giảm tối đa dung lượng truyền.
   - `CacheService` giới hạn 100 KB/khóa (UTF-8 bytes) và tối đa 6 giờ (21.600 giây). Dùng hàm thuần `splitUtf8Chunks(json, 90_000)` chia theo byte UTF-8 (an toàn với tiếng Việt đa byte), lưu các khóa `catalog:<ver>:meta` và `catalog:<ver>:<i>` (TTL 21.600s); khi đọc dùng `cache.getAll(keys)` một lần.
   - Sau mỗi lần đồng bộ ghi xong `Danh mục` ở `runner.ts`, tăng/đổi `CATALOG_CACHE_VERSION` trong Script Properties để `getCatalog()` tự động đọc dữ liệu mới (không cần xóa từng khóa cache cũ).
   - **Ghi chú về truyền 20.000 dòng qua `google.script.run`**: với định dạng tuple 7 trường, 20.000 dòng ≈ 2,4–2,8 MB JSON, trả gọn trong một lần gọi `getCatalog()` để tránh độ trễ nhiều vòng RPC của Apps Script (~0,8s/vòng). Nếu PM muốn chia thêm `getCatalogChunk(version, index)` để đề phòng vượt giới hạn payload ở kho > 30.000 dòng, có thể bổ sung ngay theo góp ý review.
2. **Hiệu năng 20.000 dòng trên trình duyệt (điện thoại 375 px)**:
   - Dựng chỉ mục 1 lần ngay khi nhận danh mục bằng `toSearchText` (`src/shared/search.ts`), tách sẵn danh sách tag đã chuẩn hóa cho mỗi dòng.
   - Lọc mỗi lần gõ dùng `parseQuery` + `matchesTokens` (so khớp tiền tố không cấp phát mảng theo dòng, đã đo ~5–15 ms cho 20.000 dòng).
   - Render tối đa **50 thẻ kết quả mỗi trang**, kèm nút **"Xem thêm"** (tuyệt đối không render 20.000 DOM node cùng lúc) + debounce 120 ms cho ô nhập liệu.
3. **Lọc Loại, lọc Tag và duyệt theo thư mục**:
   - Thanh tìm kiếm dính đầu trang (sticky) có nút xóa nhanh.
   - Hàng chip lọc **Loại**: `Tất cả`, `Nhạc`, `Video`, `Ảnh`, `PDF`, `Tài liệu`, `Khác`.
   - Lọc **Tag**: ô chọn/dropdown các tag phổ biến + cho phép bấm trực tiếp vào bất kỳ thẻ tag nào trên kết quả để lọc (gộp cả `Tag tự động` và `Tag thêm`, so sánh theo `normalize`).
   - **Duyệt thư mục**: breadcrumb (`Kho CTN > ...`) + danh sách thư mục con trực tiếp ở cấp hiện tại (kèm số file bên trong), kết hợp đồng thời với ô tìm kiếm và bộ lọc Loại/Tag.
4. **Thẻ kết quả & ảnh thu nhỏ**:
   - Thử tải `https://drive.google.com/thumbnail?id=<id>&sz=w320` (`loading="lazy"`); nếu lỗi `onerror` (hoặc trình duyệt chặn cookie/file không có thumbnail) thì tự ẩn ảnh và hiện biểu tượng SVG theo loại (`audio`, `video`, `image`, `pdf`, `doc`, `other`).
   - Nút **Mở** (`target="_blank" rel="noopener"`) mở Drive viewer và nút **Tải về** (`target="_blank" rel="noopener"`), kích thước vùng chạm ≥ 44 px thân thiện với điện thoại 375 px.
5. **Hướng dẫn khi người dùng chưa được chia sẻ quyền**:
   - Hiển thị hộp hướng dẫn ngắn gọn (có thể mở/thu gọn) ngay trên giao diện: giải thích rõ nếu bấm Mở/Tải về mà Google Drive báo *"Bạn cần quyền truy cập"*, hãy liên hệ Ban quản trị kho CTN để được chia sẻ quyền xem thư mục `CTN-Library`.
6. **Không thêm OAuth scope mới**: giữ nguyên 6 scope trong `appsscript.json`.

## 2. Danh sách file tạo / sửa / xóa

### Tạo mới
- `apps-script/src/web/catalog-data.ts` – Logic thuần phía server: lọc dòng `"Đang có"` từ `Danh mục` → tuple 7 trường (dùng `fromSheetText` và `normalize` khi cần), chia/ghép khối UTF-8 ≤ 90 KB cho `CacheService`.
- `apps-script/src/web/catalog-service.ts` – Lớp mỏng `getCatalogImpl()` (`CacheService` chia khối + `SpreadsheetApp.openById`) và `bumpCatalogCacheVersion()`.
- `apps-script/src/web/search-engine.ts` – Logic thuần phía trình duyệt: `buildClientIndex`, `filterCatalog` (query + kind + tag + folder), `listChildFolders`, `collectTopTags`, `buildDriveUrls`.
- `apps-script/src/web/styles.css` – CSS thuần ưu tiên điện thoại 375 px (không dùng framework).
- `apps-script/__tests__/catalog-data.test.ts` – Test trích xuất danh mục gọn và chia/ghép khối cache UTF-8.
- `apps-script/__tests__/search-engine.test.ts` – Test tìm kiếm không dấu, gõ dở, lọc Loại, lọc Tag, duyệt thư mục, và **đo hiệu năng với 20.000 dòng giả**.

### Sửa
- `apps-script/src/web/index.html` – Giao diện tìm kiếm tiếng Việt, mobile-first 375 px.
- `apps-script/src/web/client.ts` – Kết nối `google.script.run.getCatalog()`, quản lý bộ lọc, phân trang 50 thẻ/lần, fallback thumbnail → biểu tượng.
- `apps-script/src/sync/runner.ts` – Gọi `bumpCatalogCacheVersion()` sau khi `executeMergePhase` ghi xong `Danh mục`.
- `apps-script/src/main.ts` – Export `getCatalog()`.
- `apps-script/build.mjs` – Đọc `apps-script/src/web/styles.css` nhúng vào `/* CLIENT_CSS */` của `dist/index.html` và thêm `getCatalog` vào `GLOBAL_FUNCTIONS`.
- `apps-script/__tests__/build.test.ts` – Kiểm tra đủ 8 hàm toàn cục (có `function getCatalog(`) và kiểm tra `dist/index.html` đã nhúng đủ CSS + JS.
- `README.md` – Cập nhật hướng dẫn deploy Web App lần đầu (`clasp deploy --description "v1"`) và cập nhật giữ nguyên link web (`clasp deploy --deploymentId <id> --description "vN"`).

### Báo cáo
- `docs/briefs/reports/I-plan.md` (file này)
- `docs/briefs/reports/I-report.md` (sau khi hoàn thành)

### Không xóa file nào
Giữ nguyên toàn bộ `docs/` và `.agents/`.

## 3. Thiết kế chính

### Luồng dữ liệu Server → Client
1. **Sau mỗi lượt đồng bộ (`runner.ts`)**: gọi `bumpCatalogCacheVersion()` lưu chuỗi timestamp mới vào `PropertiesService` (`CATALOG_CACHE_VERSION`).
2. **Khi người dùng mở Web App**:
   - `doGet()` trả `dist/index.html` (title `"Kho tài nguyên CTN"`, meta viewport `width=device-width, initial-scale=1`).
   - `client.ts` gọi `google.script.run.withSuccessHandler(...).withFailureHandler(...).getCatalog()`.
   - `getCatalog()` đọc `CATALOG_CACHE_VERSION`; thử lấy `catalog:<ver>:meta` và `catalog:<ver>:0..N-1` từ `CacheService.getScriptCache()` bằng `getAll`. Nếu cache miss → mở Sheet qua `SpreadsheetApp.openById(SPREADSHEET_ID)` → đọc tab `Danh mục` một lần (`getDataRange().getValues()`) → gọi `extractActiveCatalogRows()` → chia khối ≤ 90 KB UTF-8 lưu cache 6 giờ → trả `{ updatedAt, rows }`.
3. **Trên trình duyệt (`search-engine.ts` + `client.ts`)**:
   - Dựng `IndexedItem[]` một lần (`searchText = toSearchText(...)`, `tagKeys = Set<string>` từ `autoTags` + `manualTags` đã `normalize`).
   - Mỗi lần đổi `query` / `kind` / `tag` / `folder`: chạy `filterCatalog(index, filter)` (kiểm tra lần lượt `kind` → `folder` → `tag` → `matchesTokens(searchText, tokens)`), rồi render 50 mục đầu tiên.

### Giới hạn nền tảng Apps Script đã tính tới
- Web App (`doGet` / `getCatalog`) không có active spreadsheet → luôn dùng `SpreadsheetApp.openById(SPREADSHEET_ID)`.
- `CacheService` tối đa 100 KB/khóa và 6 giờ → chia khối theo byte UTF-8 ≤ 90 KB (`splitUtf8Chunks`), đọc bằng `getAll` 1 lần, tự vô hiệu hóa bằng đổi khóa phiên bản sau đồng bộ.
- `HtmlService` không phục vụ file tĩnh ngoài → `build.mjs` nhúng toàn bộ CSS và JS đã bundle vào một file `dist/index.html` duy nhất.
- Màn hình 375 px → không dùng bảng HTML rộng gây cuộn ngang; dùng layout thẻ dọc gọn, `word-break: break-word`, nút bấm ≥ 44 px.

## 4. Kế hoạch test

| Tiêu chí nghiệm thu | Test / lệnh kiểm chứng |
|---|---|
| `getCatalog` chỉ lấy dòng `"Đang có"`, chia khối `CacheService` ≤ 90 KB UTF-8 và ghép lại nguyên vẹn | `apps-script/__tests__/catalog-data.test.ts`: test lọc `"Đang có"` / bỏ `"Đã xóa"`, bỏ dấu `'` escape, chia khối UTF-8 với chuỗi tiếng Việt > 200 KB và xác nhận từng khối ≤ 90.000 bytes |
| Tìm kiếm không dấu, gõ dở, lọc Loại, lọc Tag (`Tag tự động` + `Tag thêm`), duyệt thư mục | `apps-script/__tests__/search-engine.test.ts`: test tìm `"rung chuong"` ra file trong `RUNG CHUÔNG CHÙA`, gõ dở `"ru chu"`, lọc theo `kind`, lọc theo `Tag thêm` & `Tag tự động`, duyệt thư mục nhiều cấp |
| Hiệu năng với 20.000 dòng giả (khởi tạo < 4 giây, mỗi lần gõ < 100 ms) | `apps-script/__tests__/search-engine.test.ts`: sinh 20.000 dòng giả, đo thời gian `buildClientIndex` + đo thời gian `filterCatalog` với query 2 từ, lọc loại, lọc tag, duyệt thư mục; ghi số đo thực tế vào `I-report.md` |
| Build đủ 8 hàm toàn cục + `dist/index.html` có CSS & JS | `apps-script/__tests__/build.test.ts` + chạy `npm run check` và `npm run gas:build` |
| Chủ dự án deploy, mở trên điện thoại kiểm chứng thực tế | Hướng dẫn từng bước trong `I-report.md` và `README.md` |

## 5. Phần chủ dự án phải tự làm (sau khi duyệt và code xong)

1. Đẩy code mới lên Apps Script:
   ```powershell
   npm run gas:push
   ```
2. Deploy Web App lần đầu và ghi lại `deploymentId` cùng đường link Web App:
   ```powershell
   clasp deploy --description "v1"
   ```
   *(Các lần cập nhật sau **luôn** dùng `clasp deploy --deploymentId <DEPLOYMENT_ID> --description "v2"` để giữ nguyên link web.)*
3. Mở link Web App trên điện thoại (hoặc trình duyệt thu nhỏ 375 px) bằng tài khoản đã được chia sẻ quyền:
   - Tìm `"rung chuong"` → kiểm tra ra file trong `RUNG CHUÔNG CHÙA`.
   - Thử lọc theo Loại, bấm chọn Tag, duyệt vào thư mục con.
   - Bấm **Mở** kiểm tra nghe được `mp3`, xem được `mp4`, đọc được `PDF`; bấm **Tải về** kiểm tra tải file.
4. Thử mở link Web App bằng một tài khoản Google **chưa được chia sẻ** thư mục `CTN-Library` → bấm **Mở** xác nhận Google Drive báo không có quyền truy cập, và trên web hiện rõ hướng dẫn liên hệ xin quyền.
