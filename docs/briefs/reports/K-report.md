# Báo cáo Brief K – Làm đẹp giao diện web tìm kiếm (Phương án D – Tàng Kinh Các Biên tập & Bento)

Nhánh làm việc: `feat/k-web-ui` (từ `main`, chưa merge).
Phương án chủ dự án chọn: **Phương án D – Tàng Kinh Các (Biên tập & Bento)**, chế độ sáng.

## 1. Đã làm gì (danh sách commit)

- `9320b28` `docs: add Brief K UI/UX design plan and 375px mockups` – Thiết kế hệ thống & 2 phương án A, B.
- `d53e34c` `docs: add distinctive Options C (Zen Sanctuary) and D (Editorial Bento) mockups to Brief K plan` – Bổ sung 2 phương án có bản sắc rõ hơn (C và D) theo phản hồi chủ dự án.
- *(commit tiếp theo)* `feat: implement Option D Editorial Bento web UI and fix search clear button and footer` – Triển khai toàn bộ Phương án D trong `apps-script/src/web/index.html`, `styles.css`, `client.ts`:
  - Tiêu đề ấn phẩm có chân (`Georgia`) kèm gạch chỉ vàng đồng; thân chữ `system-ui` **16 px** không tải phông/tài nguyên ngoài.
  - Chọn loại tài liệu dạng **lưới Bento** (3 cột trên 375 px, 1 hàng trên 1280 px), người lớn tuổi nhìn thấy đủ loại mà không cần vuốt ngang, ẩn loại có 0 file.
  - Thẻ kết quả 2 tầng (thông tin + ảnh thu nhỏ/SVG theo màu từng loại file ở trên, dải hành động **Mở file | Tải về** cao 46 px ở chân thẻ); 1 cột trên 375 px và lưới 2 cột cân đối trên 1280 px.
  - Sửa lỗi 2 nút xóa ở ô tìm kiếm (`type="text" inputmode="search"` + ẩn `::-webkit-search-cancel-button`, chỉ giữ duy nhất 1 nút xóa SVG).
  - Sửa chân trang thành `"Danh mục cập nhật lúc <updatedAt>"`.
  - Bỏ emoji `📁` ở nút thư mục con, thay bằng SVG thư mục đồng bộ; thêm `:focus-visible` rõ ràng và hỗ trợ `prefers-reduced-motion`.
- *(commit tiếp theo)* `test: update web build and XSS tests for Option D UI` – Cập nhật kiểm tra chân trang, `type="text"`, và cấu trúc thẻ XSS trong `build.test.ts` & `search-engine.test.ts`.
- *(commit tiếp theo)* `docs: add Brief K acceptance screenshots and completion report` – Lưu đủ 8 ảnh chụp màn hình 375 px & 1280 px vào `docs/briefs/reports/K-screenshots/` và báo cáo này.

## 2. Bảng tỷ lệ tương phản các cặp màu chính (WCAG 2.1, yêu cầu ≥ 4,5:1)

| Thành phần | Chữ / Biểu tượng | Nền | Tỷ lệ tương phản | Đạt chuẩn |
|---|---|---|---|---|
| Chữ chính trên thẻ | `#1C242B` | `#FFFFFF` | **15,71 : 1** | AAA |
| Chữ chính trên nền trang (giấy lụa) | `#1C242B` | `#FAF8F4` | **14,81 : 1** | AAA |
| Chữ phụ trên thẻ | `#525D66` | `#FFFFFF` | **6,74 : 1** | AA+ |
| Chữ phụ trên nền trang | `#525D66` | `#FAF8F4` | **6,35 : 1** | AA+ |
| Tiêu đề & nút "Mở file" | `#1E3A52` | `#FFFFFF` / `#FCFBF9` | **11,78 : 1** / **11,39 : 1** | AAA |
| Ô Bento đang chọn (nhãn) | `#FFFFFF` | `#1E3A52` | **11,78 : 1** | AAA |
| Ô Bento đang chọn (số mục) | `#D6E4F0` | `#1E3A52` | **9,10 : 1** | AAA |
| Tag tự động | `#1E3A52` | `#E8EFF5` | **10,15 : 1** | AAA |
| Tag thêm (vàng đồng) | `#8C5319` | `#F7ECDD` | **5,35 : 1** | AA |
| Hộp báo lỗi | `#991B1B` | `#FEF2F2` | **7,60 : 1** | AAA |
| Loại `Nhạc` (`audio`) | `#7A4212` | `#F5E9D6` | **6,69 : 1** | AA+ |
| Loại `Video` (`video`) | `#8E2B22` | `#F6E6E4` | **6,89 : 1** | AA+ |
| Loại `Ảnh` (`image`) | `#1E5636` | `#E4F0E8` | **7,35 : 1** | AAA |
| Loại `PDF` (`pdf`) | `#8B1E3F` | `#F4E4E8` | **7,26 : 1** | AAA |
| Loại `Tài liệu` (`doc`) | `#1E4A73` | `#E6EEF5` | **7,85 : 1** | AAA |
| Loại `Khác` (`other`) | `#4B463E` | `#ECE9E2` | **7,72 : 1** | AAA |

## 3. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| `npm run check` đạt (toàn bộ test cũ + mới) | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`: **116/116 test** trên 13 file test (gồm XSS, benchmark 20.000 dòng: dựng chỉ mục `686 ms`, lọc 2 từ `13,6 ms`, lọc kết hợp `10,9 ms`) |
| `npm run gas:build` không báo lỗi `//` | Đạt | `build.mjs` + `build.test.ts` (kiểm tra xóa `/\/\/.*$/gm` không đổi nội dung + chạy thực tế trong `jsdom`) |
| Ràng buộc phạm vi: chỉ sửa `apps-script/src/web/**` và test của web; không tải tài nguyên ngoài | Đạt | Không đụng `sync/`, `sheet/`, `src/shared/`, `build.mjs`; 100% phông hệ thống & SVG inline |
| Sửa 2 lỗi nhỏ: 1 nút xóa ở ô tìm kiếm; chân trang `"Danh mục cập nhật lúc …"` | Đạt | Đã kiểm chứng tự động trong `build.test.ts` và trực quan trên ảnh chụp |
| Ảnh chụp màn hình 375 px & 1280 px cho 4 trạng thái (đang tải, có kết quả, không có kết quả, lỗi) | Đạt | Lưu đủ 8 file trong `docs/briefs/reports/K-screenshots/` (`375px-{results,loading,empty,error}.png` và `1280px-{results,loading,empty,error}.png`) |
| Báo cáo có bảng tỷ lệ tương phản các cặp màu chính | Đạt | Mục 2 ở trên (16 cặp màu, tất cả đều từ `5,35:1` đến `15,71:1`) |
| Chủ dự án chạy `npm run gas:deploy` và kiểm tra trên điện thoại | Chờ chủ dự án tự thử | Xem mục 4 bên dưới |

## 4. Các bước để chủ dự án tự thử & nghiệm thu

1. Mở PowerShell tại thư mục dự án (`d:\Dev\AI\ctn-library`) và chạy:
   ```powershell
   npm run gas:deploy
   ```
2. Mở link web trên điện thoại (và máy tính):
   https://script.google.com/macros/s/AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg/exec
3. Kiểm tra thực tế:
   - Giao diện đẹp, dễ đọc trên điện thoại (chữ to rõ, không bị tràn ngang, lưới Bento chọn Loại dễ bấm).
   - Gõ từ khóa trong ô tìm kiếm → chỉ hiện **1 nút xóa** `×`, bấm để xóa nhanh.
   - Thử lọc theo Loại (ô Bento), lọc Tag, duyệt Thư mục, bấm **Mở file** và **Tải về**.
   - Kéo xuống cuối trang thấy dòng `"Danh mục cập nhật lúc …"`.

## 5. Quyết định kỹ thuật và lý do

- **Chỉ dùng `Georgia` (phông có chân hệ thống) cho tiêu đề `h1`, giữ `system-ui` không chân cho toàn bộ nội dung**: tạo điểm nhấn trang nghiêm kiểu thư viện sách quý nhưng vẫn đảm bảo người lớn tuổi đọc tên file/đường dẫn nhỏ trên màn hình điện thoại dễ dàng nhất.
- **Lưới Bento 3 cột (mobile) → tự giãn 1 hàng (desktop)**: thay cho dải chip cuộn ngang dễ bị ẩn mất các loại phía sau trên điện thoại, giúp nhìn rõ số lượng từng loại ngay từ màn hình đầu tiên.
- **Tắt hiệu ứng shimmer khi bật `prefers-reduced-motion: reduce`**: đảm bảo thân thiện với người nhạy cảm chuyển động và không tốn tài nguyên trên điện thoại cũ.

## 6. Rủi ro hoặc việc còn dở

- Chưa bật chế độ tối tự động (`prefers-color-scheme: dark`) theo đề xuất mặc định; nếu sau khi dùng thử chủ dự án muốn bổ sung dark mode thì có thể thêm nhanh bằng 1 khối `@media (prefers-color-scheme: dark)` trong `styles.css`.
- Chờ chủ dự án chạy `npm run gas:deploy` và nghiệm thu trước khi merge `feat/k-web-ui` vào `main`.
