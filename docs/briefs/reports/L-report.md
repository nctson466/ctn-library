# Báo cáo Brief L – Refactor toàn bộ giao diện Web sang Danh sách gọn (UI/UX Pro Max)

Nhánh làm việc: `feat/l-refactor-web-ui` (từ `main`, chưa merge).

## 1. Đã làm gì (danh sách commit)

- `0983faf` `feat(web): refactor UI to unified compact list with highlight, tag dialog, saved basket, and lightbox`:
  - Chuyển đổi toàn bộ phần hiển thị kết quả từ thẻ lớn (Card 2 tầng) sang **Danh sách gọn (Unified Compact Row)** duy nhất, giữ nguyên tông Sáng Giấy lụa ấm (`#FAF8F4` / `#FFFFFF`), loại bỏ hoàn toàn các nút chuyển đổi không cần thiết (`Thẻ/Gọn`, `A+`, `Sáng/Tối`).
  - **Tô sáng từ khóa không dấu (`<mark class="hl-mark">`)** trực tiếp trên tên tiếng Việt có dấu (xử lý an toàn cả chuỗi Unicode NFC và NFD, không làm đứt dấu thanh tổ hợp).
  - **Số lượng động trên ô Bento (`computeContextualKindCounts`)**: cập nhật tức thì số lượng file của từng loại theo từ khóa, thư mục và tag đang lọc.
  - **Đường dẫn thư mục bấm được ngay trên dòng kết quả** (`button.row-folder-btn`): chạm 1 lần để lọc trọn bộ file cùng thư mục.
  - **Tắt tải Thumbnail thừa cho file Nhạc (`audio`) và `other`**: hiện trực tiếp biểu tượng SVG sắc nét, loại bỏ hàng loạt request ảnh lỗi `404` khi mở thư mục nhiều bài MP3.
  - **Hộp chọn Tag có ô gõ lọc nhanh (`#tagModal`)**: thay thế `<select>` dài bằng hộp thoại tìm tag không dấu, phân biệt màu giữa `Tag tự động` và `Tag thêm` (hỗ trợ tách tag bằng cả `,`, `;` và xuống dòng).
  - **Giỏ chuẩn bị lễ (`#savedModal`)**: lưu tạm trên trình duyệt (`localStorage` có bọc `try/catch` an toàn), xuất danh sách đánh số kèm link Google Drive để **dán gửi nhóm Zalo 1 chạm** (có cơ chế dự phòng `textarea` cho iframe của Apps Script).
  - **Dải Gợi ý nhanh & Vừa mở gần đây (`#discoveryStrip`)**: hiển thị top 5 tag phổ biến và tối đa 5 tài liệu vừa mở gần nhất khi ô tìm kiếm đang trống.
  - **Hộp xem ảnh phóng to (`#lightboxModal`)**: bấm vào ảnh thu nhỏ của dòng `Ảnh` để xem nhanh ảnh lớn (`sz=w1200`), chuyển ảnh Trước/Tiếp bằng nút hoặc phím mũi tên `←` / `→`.
  - **Sắp xếp 4 chế độ**: `Mặc định` (ưu tiên khớp tên), `Mới cập nhật` (truyền thêm cột `Sửa lần cuối` ở `CatalogTuple` payload `v2`, tự động phân tách khóa cache `catalog:p2:...`), `Tên A → Z` (tiếng Việt), và `Dung lượng giảm dần`.
  - **Thu gọn Header khi cuộn & Nút lên đầu trang (`#backToTopBtn`)**: nhường tối đa diện tích dọc cho danh sách trên màn hình điện thoại 375 px.
- `0f64882` `test(web): cover compact row UI, NFD highlight, dynamic facets, sorting, and modal focus`:
  - Mở rộng `catalog-data.test.ts`, `search-engine.test.ts`, `build.test.ts` kiểm tra đầy đủ payload `v2`, sắp xếp, đếm Bento động, tô sáng NFC/NFD, chống XSS bằng `createElement`/`textContent` (0 lần gọi `innerHTML`), bẫy phím `Tab`/`Escape` trả lại `focus` của hộp thoại, Lightbox và Giỏ chuẩn bị lễ trong `jsdom`.

## 2. Bảng tỷ lệ tương phản các cặp màu chính (WCAG 2.1 ≥ 4,5:1)

| Thành phần | Chữ / Biểu tượng | Nền | Tỷ lệ tương phản | Chuẩn WCAG |
| --- | --- | --- | --- | --- |
| Chữ chính trên dòng kết quả | `#1C242B` | `#FFFFFF` | **15,71 : 1** | AAA |
| Chữ chính trên nền trang | `#1C242B` | `#FAF8F4` | **14,81 : 1** | AAA |
| Từ khóa tô sáng (`mark.hl-mark`) | `#1C242B` | `#FDE68A` | **13,10 : 1** | AAA |
| Chữ phụ (dung lượng, đường dẫn) | `#525D66` | `#FFFFFF` | **6,74 : 1** | AA+ |
| Tiêu đề & nút `Mở` (hover/active) | `#FFFFFF` | `#1E3A52` | **11,78 : 1** | AAA |
| Nút `Mở` mặc định & Tag tự động | `#1E3A52` | `#E8EFF5` | **10,15 : 1** | AAA |
| Nút `Đã lưu` & Tag thêm (vàng đồng) | `#8C5319` | `#F7ECDD` | **5,35 : 1** | AA |
| Hộp báo lỗi | `#991B1B` | `#FEF2F2` | **7,60 : 1** | AAA |
| Nhãn & biểu tượng 6 loại file | `#7A4212` … `#1E4A73` | `#F5E9D6` … `#E6EEF5` | **6,69 : 1 → 7,85 : 1** | AA+ / AAA |

## 3. Tiêu chí nghiệm thu & Kiểm tra chuẩn `ui-ux-pro-max`

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
| --- | --- | --- |
| `npm run check` đạt toàn bộ | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`: **118/118 test** trên 13 file test đạt |
| `npm run gas:build` không chứa `//` trong inline JS/CSS | Đạt | `build.mjs` + `build.test.ts` (giả lập `HtmlService` cắt `/\/\/.*$/gm` vẫn giữ nguyên 100% mã và chạy tốt trong `jsdom`) |
| Bảo mật chống XSS tuyệt đối | Đạt | Dựng toàn bộ dòng kết quả, `<mark>` tô sáng và cả biểu tượng SVG bằng `createElement` / `createElementNS` + `textContent` (**0 lần gán `innerHTML`** trong `client.ts`), kiểm chứng trong `search-engine.test.ts` |
| Chuẩn `ui-ux-pro-max` (SVG đồng bộ, vùng chạm ≥ 44 px, bẫy focus hộp thoại) | Đạt | 0 emoji làm icon; mọi nút hành động (`Mở`, `Tải về`, `Lưu`, `Xóa từ khóa`, `Đóng`) cao ≥ 44 px; mở hộp thoại giữ `Tab` bên trong và nhấn `Escape` trả `focus` đúng về nút vừa bấm; giữ duy nhất 1 vùng `role="status"` (`#resultCount`) |
| Hiệu năng trên 20.000 dòng dữ liệu giả | Đạt | `buildIndex = 434,6 ms` (< 4.000 ms), `query + đếm Bento động = 30,9 ms` (< 100 ms), `lọc kết hợp + sắp xếp = 7,7 ms` (< 100 ms) |
| Bố cục thích ứng điện thoại 375 px & máy tính 1280 px | Đạt | Trên 375 px tên file chiếm trọn chiều ngang (không bị ép hẹp bởi cụm nút), cụm nút `Mở · Tải về · Lưu` căn gọn bên dưới; từ 640 px trở lên tự chuyển thành 1 hàng ngang duy nhất |

## 4. Các bước để chủ dự án tự thử & cập nhật lên Web

1. Trên máy tính của bạn (tại thư mục repo), kéo nhánh `feat/l-refactor-web-ui` về (nếu bạn muốn thử trước khi merge) và chạy:
   ```powershell
   git fetch origin
   git checkout feat/l-refactor-web-ui
   npm ci
   npm run check
   npm run gas:deploy
   ```
   *(Nhờ khóa cache đã gắn tiền tố phiên bản `catalog:p2:...`, ngay sau khi `gas:deploy` xong trang web sẽ tự động nạp định dạng mới có kèm ngày `Sửa lần cuối` mà không cần bấm làm mới thủ công trên Sheet).*
2. Mở link web trên điện thoại và máy tính:
   https://script.google.com/macros/s/AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg/exec
3. Thử nghiệm nhanh:
   - Gõ từ khóa không dấu → chữ khớp trên tên file được tô nền vàng dịu, số mục trên các ô Bento nhảy theo từ khóa.
   - Bấm vào tên thư mục nhỏ dưới tên file → lọc ngay các file cùng thư mục đó.
   - Bấm biểu tượng đánh dấu ở cuối dòng trên 2–3 file → bấm nút **Đã lưu** ở góc trên → bấm **Chép danh sách gửi Zalo** rồi dán thử ra ghi chú/Zalo.
   - Bấm nút **Tag** để gõ lọc tag nhanh; đổi thử mục **Sắp xếp: Mới cập nhật**; bấm vào ô ảnh nhỏ của một file `Ảnh` để xem phóng to.

## 5. Quyết định kỹ thuật agent tự đưa ra và lý do

- **Tách 2 vùng hiển thị trong cùng 1 dòng gọn ở màn hình `< 640px`, gộp 1 hàng ngang ở `≥ 640px`**: Trên màn hình 375 px, nếu nhồi cả ảnh 44 px + tên file + 3 nút hành động cao 44 px trên cùng 1 hàng ngang thì phần tên file chỉ còn ~125 px (tên tiếng Việt dài bị gãy làm 4–5 dòng rất khó đọc). Đưa cụm nút xuống góc phải ngay dưới thông tin ở `< 640px` giúp tên file rộng ~275 px (chỉ 1–2 dòng thoáng mắt) trong khi tổng chiều cao mỗi mục vẫn rất gọn.
- **Dựng biểu tượng SVG bằng `document.createElementNS` thay cho `innerHTML`**: Loại bỏ triệt để mọi lệnh gán `innerHTML` trong mã nguồn client, vừa tuyệt đối an toàn XSS vừa không bao giờ lo dính ký tự lạ khi đóng gói qua `HtmlService`.
- **Thêm tiền tố `p2` vào khóa `CacheService` (`catalog:p2:<ver>:...`)**: Khi nâng cấp `CatalogTuple` từ 7 lên 8 phần tử (thêm `modifiedTime`), việc đổi tên khóa cache giúp trang web tự đọc lại dữ liệu mới từ Sheet ngay lần mở đầu tiên sau khi deploy, vẫn tương thích ngược 100% nếu gặp tuple 7 phần tử cũ.

## 6. Rủi ro hoặc việc còn dở

- Chưa push nhánh `feat/l-refactor-web-ui` lên GitHub hay merge vào `main` — sẵn sàng push/merge ngay khi bạn xác nhận nghiệm thu.
