# Báo cáo Brief I [S2-3] – Web tìm kiếm

Nhánh làm việc: `feat/s2-3-web` (từ `main`, chưa merge).

## 1. Đã làm gì (danh sách commit)

- `8729200` `docs: add implementation plan for brief I` – Ghi plan `docs/briefs/reports/I-plan.md`.
- `3ac9ed6` `feat: export FILE_KINDS and implement chunked server catalog cache` – Export `FILE_KINDS` từ `src/shared/files.ts`; tạo `catalog-data.ts` (trích xuất dòng `"Đang có"`, kiểm tra Drive ID, chia/ghép khối UTF-8 ≤ 90 KB) và `catalog-service.ts` (`getCatalogImpl` trả chuỗi JSON gọn, `refreshCatalogCacheImpl` đổi phiên bản & làm nóng cache).
- `5206862` `feat: implement mobile-first web search engine and UI` – Tạo `search-engine.ts` (dựng chỉ mục 1 lần, lọc query/loại/tag/thư mục, xếp hạng khớp tên lên trước, duyệt thư mục, mã hóa/giải mã URL hash, định dạng kích thước kiểu Việt), `styles.css` (mobile-first 375 px, không dùng framework), `index.html`, và `client.ts` (an toàn XSS bằng `textContent`/`createElement`, phân trang 50 thẻ/lần, fallback thumbnail → biểu tượng SVG, `google.script.history`/`url`).
- `6017e8b` `feat: warm web cache after sync, add refresh menu, and update build/README` – Gọi `refreshCatalogCacheImpl(ss)` ngay sau `executeMergePhase` trong `runner.ts`; thêm menu **CTN → Làm mới trang web** (`refreshWebCatalog`) và `getCatalog` trong `main.ts`; nhúng `styles.css` và 9 hàm toàn cục trong `build.mjs`; cập nhật hướng dẫn deploy giữ nguyên link web trong `README.md`.
- `c970ac0` `test: add catalog cache, search engine, XSS, 20k benchmark, and build tests` – Thêm 10 test mới cho `catalog-data`, `search-engine`, XSS, benchmark 20.000 dòng, và cập nhật `build.test.ts` (tổng **108 test** trên 12 file test).

## 2. Tiêu chí nghiệm thu & 6 điểm bắt buộc từ PM review

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| `npm run check` qua (`typecheck` + `lint` + `format:check` + `test`) | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`: **108/108 test** qua trên 12 file test |
| `npm run gas:build` ra đủ 9 hàm toàn cục và `dist/index.html` có CSS + JS | Đạt | `apps-script/__tests__/build.test.ts`: `dist/Code.js` có đủ `onOpen`, `setupSheet`, `doGet`, `syncLibrary`, `syncLibraryConfirmMassDelete`, `continueSync`, `installHourlyTrigger`, `getCatalog`, `refreshWebCatalog`; `dist/index.html` đã nhúng `styles.css` và `client.ts` |
| `getCatalog()` chỉ trả dòng `"Đang có"`, mở Sheet bằng `openById`, cache `CacheService` chia khối UTF-8 ≤ 90 KB | Đạt | `apps-script/__tests__/catalog-data.test.ts`: kiểm tra lọc `"Đang có"`, bỏ `"Đã xóa"`, chia chuỗi tiếng Việt > 200 KB thành các khối ≤ 90.000 bytes UTF-8 và ghép lại nguyên vẹn |
| Tìm kiếm không dấu, gõ dở, lọc Loại, lọc Tag (`Tag tự động` + `Tag thêm`), duyệt thư mục | Đạt | `apps-script/__tests__/search-engine.test.ts`: kiểm tra `"rung chuong"` / `"ru chu"`, lọc theo `kind`, `autoTags`, `manualTags`, `folder`, `listChildFolders`, `collectTopTags` |
| Hiệu năng với 20.000 dòng giả (< 4 giây khởi tạo, < 100 ms mỗi lần gõ) | Đạt | Số đo thực tế trong `search-engine.test.ts` với **20.000 dòng giả**: `buildClientIndex = 497,7 ms` (< 4.000 ms), `filterCatalog` (query 2 từ `"rung chuong"`) = **9,66 ms** (< 100 ms), `comboFilter` (query + Loại + Tag + Thư mục) = **3,99 ms** (< 100 ms) |
| *[I-review #1]* Không chèn dữ liệu danh mục bằng `innerHTML`; lọc chặt Drive ID `/^[A-Za-z0-9_-]+$/` | Đạt | `renderResultCard` chỉ dùng `textContent`/`createElement`/`setAttribute` (chỉ SVG tĩnh dùng `innerHTML`); test XSS với `<img src=x onerror=...><script>...</script>.jpg` trong `search-engine.test.ts` xác nhận `innerHTML` không được gọi và không tạo thẻ `<script>`/`<svg>` |
| *[I-review #2]* `getCatalog()` trả về chuỗi JSON `{"v":1,"updatedAt":"…","rows":[[…]]}` | Đạt | `serializeCatalogPayload` + `getCatalogImpl()` trả thẳng `string`; `client.ts` tự `JSON.parse` |
| *[I-review #3]* Làm nóng cache ngay sau đồng bộ + menu **CTN → Làm mới trang web** | Đạt | `runner.ts` gọi `refreshCatalogCacheImpl(ss)` trong `try/catch` (lỗi chỉ `console.warn`); menu `CTN → Làm mới trang web` gọi `refreshWebCatalog` |
| *[I-review #4]* Trạng thái đang tải / lỗi / không có kết quả + chân trang "Cập nhật lúc …" | Đạt | Đầy đủ khung xám `"Đang tải danh mục…"`, thông báo lỗi + nút **Tải lại**, thông báo trống + nút **Xóa bộ lọc**, chân trang `"Cập nhật lúc <updatedAt>"` |
| *[I-review #5]* Nhãn Loại lấy từ `FILE_KINDS` trong `src/shared`, ẩn chip loại có 0 file | Đạt | `KIND_LABELS` ánh xạ đủ `FILE_KINDS` (`Nhạc`, `Video`, `Ảnh`, `PDF`, `Tài liệu`, `Khác`); `renderKindChips` bỏ qua loại có `count <= 0` |
| *[I-review #6]* Lưu trạng thái tìm kiếm trên URL hash qua `google.script.history` / `google.script.url` | Đạt | `encodeFilterHash` & `decodeFilterHash` (`search-engine.test.ts`) + tích hợp `google.script.history.replace` & `google.script.url.getLocation` trong `client.ts` |
| *[Góp ý nhỏ]* Khớp tên lên trước; file > 100 MB có ghi chú; định dạng `11,1 MB` | Đạt | `filterCatalog` tách `nameMatches` trước `otherMatches` trong 1 lượt duyệt O(N); `isLargeFile` (> 100 MB) hiện dòng `"File lớn: Google sẽ hỏi xác nhận trước khi tải."`; `formatSizeVN` trả dạng `11,1 MB` |
| Chủ dự án deploy, mở trên điện thoại kiểm chứng thực tế | Chờ chủ dự án tự thử | Xem mục 3 bên dưới |

## 3. Hướng dẫn deploy & tự thử cho chủ dự án

> **Lưu ý về quyền truy cập Web App (`USER_DEPLOYING / ANYONE`)**:
> Ai có tài khoản Google và biết đường link web đều có thể mở trang web và xem **danh sách tên file** trong danh mục. Tuy nhiên, khi bấm **Mở** hoặc **Tải về**, **Google Drive vẫn là nơi kiểm soát quyền thật**: tài khoản chưa được chia sẻ thư mục `CTN-Library` sẽ không xem/nghe/tải được file và Google Drive sẽ báo không có quyền.

### Bước 1: Đẩy code mới lên Apps Script
Mở PowerShell tại thư mục dự án (`d:\Dev\AI\ctn-library`) và chạy:

```powershell
npm run gas:push
```

### Bước 2: Deploy Web App lần đầu (để lấy link cố định)
```powershell
clasp deploy --description "v1"
```
- Lệnh sẽ in ra một mã `deploymentId` (dạng `AKfycb...` — mã này **không phải bí mật**).
- Ghi lại `deploymentId` đó vào mục `DEPLOYMENT_ID` trong file `README.md`.
- Đường link trang web có dạng:
  `https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`
- **Mở link này một lần trên trình duyệt bằng tài khoản chủ dự án** để Google xác nhận/cấp quyền chạy Web App nếu có hỏi.

### Bước 3: Các lần cập nhật web về sau (giữ nguyên link web)
Mỗi khi có bản sửa mới, **luôn** dùng kèm `--deploymentId` đã ghi ở Bước 2:

```powershell
npm run gas:push
clasp deploy --deploymentId <DEPLOYMENT_ID> --description "v2"
```

*(Nếu chạy `clasp deploy` mà quên `--deploymentId`, Google sẽ tạo ra một đường link mới khác link cũ.)*

### Bước 4: Tự thử trên điện thoại (hoặc trình duyệt thu nhỏ 375 px)
1. Mở link web bằng tài khoản đã được chia sẻ quyền xem kho:
   - Gõ `rung chuong` → kiểm tra hiện các file thuộc `RUNG CHUÔNG CHÙA`, các file khớp ở tên đứng trên.
   - Bấm các chip **Loại** (`Nhạc`, `Video`, `Ảnh`, `PDF`…), chọn **Tag** (hoặc bấm trực tiếp vào thẻ tag trên một kết quả), bấm **Duyệt thư mục** để đi vào thư mục con.
   - Bấm **Mở** trên file `mp3`, `mp4`, `PDF` → kiểm tra nghe/xem/đọc được trực tiếp bằng trình xem Google Drive; bấm **Tải về** kiểm tra tải file.
   - Thử sửa một ô **Tag thêm** trên Sheet rồi bấm menu **CTN → Làm mới trang web**, tải lại trang web để thấy tag mới hiện ra ngay.
2. Mở link web bằng một tài khoản Google **chưa được chia sẻ** thư mục `CTN-Library`:
   - Bấm **Mở** trên một file bất kỳ → xác nhận Google Drive báo không có quyền truy cập, và trên trang web có mục hướng dẫn liên hệ xin quyền.

## 4. Quyết định kỹ thuật và lý do

- **Tự tính độ dài UTF-8 (`utf8ByteLength` & `splitUtf8Chunks`) không phụ thuộc `Buffer` hay `TextEncoder`**: Apps Script V8 không có `Buffer` của Node và có thể khác biệt `TextEncoder`, nên viết hàm thuần xử lý cả cặp surrogate (emoji 4 bytes) giúp chạy giống hệt nhau trên cả Vitest và Apps Script, đảm bảo mọi khối cache luôn ≤ 90.000 bytes (an toàn dưới ngưỡng 100 KB của `CacheService`).
- **Sắp xếp một lần lúc dựng chỉ mục + phân 2 nhóm O(N) khi lọc**: `buildClientIndex` sắp sẵn theo `folder` rồi `name` bằng `Intl.Collator('vi')` một lần duy nhất; khi người dùng gõ từ khóa, `filterCatalog` chỉ duyệt tuyến tính 1 lần tách `nameMatches` và `otherMatches` rồi ghép lại — không tốn chi phí sort ở mỗi lần gõ (~9,7 ms cho 20.000 dòng).
- **Render 50 thẻ/lần kèm nút "Xem thêm"**: tránh tạo hàng nghìn phần tử DOM cùng lúc gây giật trên điện thoại, giữ trải nghiệm mượt mà ở màn hình 375 px.

## 5. Rủi ro hoặc việc còn dở

- Chưa deploy và kiểm chứng trực tiếp trên điện thoại thật với tài khoản Google của chủ dự án (chờ chủ dự án làm theo mục 3).
- Ảnh thu nhỏ `https://drive.google.com/thumbnail?id=<id>&sz=w320` phụ thuộc phiên đăng nhập Google trên trình duyệt di động (một số trình duyệt chặn cookie bên thứ ba trong iframe Apps Script có thể khiến ảnh lỗi — khi đó thẻ tự động chuyển sang biểu tượng SVG theo loại file nên giao diện vẫn gọn gàng).
