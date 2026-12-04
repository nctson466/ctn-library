# Plan Brief K – Làm đẹp giao diện web tìm kiếm (UI/UX Pro Max)

## 1. Hiểu bài toán và kết quả từ skill `ui-ux-pro-max`

### Hiểu bài toán
Nâng cấp toàn bộ phần giao diện (nhìn và trải nghiệm sử dụng trên điện thoại 375 px) của trang web tìm kiếm Kho tài nguyên CTN trong `apps-script/src/web/` theo phong cách **thanh tịnh, ấm áp, trang nghiêm, dễ đọc cho mọi lứa tuổi (đặc biệt người lớn tuổi)**, đồng thời sửa 2 lỗi nhỏ đã biết (ô tìm kiếm hiện 2 nút xóa; chân trang ghi rõ `"Danh mục cập nhật lúc …"`). Không thay đổi chức năng, dữ liệu, bảo mật XSS, kiểm tra `//` của `HtmlService`, hay mã ở `sync/`, `sheet/`, `src/shared/`.

### Tổng hợp gợi ý từ công cụ `ui-ux-pro-max`
- **Mẫu bố cục**: *FAQ/Documentation Search* — thanh tìm kiếm nổi bật dính đầu trang, lọc nhanh theo nhóm (Loại), duyệt theo danh mục (Thư mục/Tag), hộp hướng dẫn xin quyền gọn gàng.
- **Phong cách & Trợ năng**: *Minimalism & Swiss Style* kết hợp bảng màu trầm ấm dịu mắt — độ tương phản chữ/nền ≥ 4,5:1 (đạt mức AAA ≥ 7:1 cho chữ chính & chữ phụ), không dùng emoji làm biểu tượng cấu trúc (thay toàn bộ bằng SVG đồng bộ nét 2 px), vùng bấm ≥ 44 px, khoảng cách giữa các nút ≥ 8 px, viền `focus-visible` rõ ràng cho bàn phím, tôn trọng `prefers-reduced-motion`.

---

## 2. Hai phương án giao diện để chủ dự án chọn

Cả hai phương án đều dựng từ HTML/CSS thuần (không Google Fonts, không CDN), cỡ chữ thân **16 px**, nút bấm cao **≥ 44 px**, có ảnh chụp 375 px từ file tĩnh trong `docs/briefs/reports/K-mockups/`:

| Tiêu chí | **Phương án A – Giấy kinh ấm áp** | **Phương án B – Thanh tịnh trắng tối giản** | **Phương án C – Thiền viện Xanh trầm & Vàng đồng** | **Phương án D – Tàng Kinh Các Biên tập & Bento** |
|---|---|---|---|---|
| Ảnh chụp 375 px | `K-mockups/option-a-375px.png` | `K-mockups/option-b-375px.png` | `K-mockups/option-c-375px.png` | `K-mockups/option-d-375px.png` |
| File HTML xem thử | `K-mockups/option-a.html` | `K-mockups/option-b.html` | `K-mockups/option-c.html` | `K-mockups/option-d.html` |
| Điểm nổi bật | Ấm áp kiểu giấy ngà, nâu gỗ trầm & xanh bồ đề | Sáng rõ tối giản, xanh thiền trầm | **Hero xanh ngọc trầm có họa tiết hoa sen mảnh + chỉ vàng đồng, thanh tìm kiếm nổi, vạch màu phân loại bên trái thẻ** | **Tiêu đề có chân kiểu thư viện sách (`Georgia`), lưới Bento 2×3 chọn Loại không cần vuốt ngang, thẻ 2 tầng tách dải hành động** |

### Đề xuất về chế độ tối (`prefers-color-scheme: dark`)
- **Đề xuất mặc định**: **Chưa bật dark mode tự động** (chỉ dùng chế độ sáng dịu mắt) để màu sắc nhất quán và tránh trường hợp người lớn tuổi vô tình bật chế độ tối trên điện thoại thấy khó đọc.
- Nếu chủ dự án muốn **có dark mode tự động theo cài đặt máy**, chỉ cần ghi `"Dark mode: Có"` trong `docs/briefs/reviews/K-review.md` — sẽ bổ sung bộ token dark mode đạt tương phản ≥ 4,5:1 (nền than trầm, không đen kịt).

---

## 3. Hệ thống thiết kế & bảng tỷ lệ tương phản (WCAG 2.1 ≥ 4,5:1)

### Bảng màu Phương án A – Giấy kinh ấm áp

| Vai trò | Mã màu chữ / nền | Tỷ lệ tương phản | Chuẩn WCAG |
|---|---|---|---|
| Chữ chính trên thẻ | `#231F1A` trên `#FFFDF9` | **16,12 : 1** | AAA |
| Chữ chính trên nền trang | `#231F1A` trên `#F7F3EB` | **14,80 : 1** | AAA |
| Chữ phụ trên thẻ | `#595146` trên `#FFFDF9` | **7,68 : 1** | AAA |
| Chữ phụ trên nền trang | `#595146` trên `#F7F3EB` | **7,05 : 1** | AAA |
| Nút chính ("Mở", chip đang chọn) | `#FFFFFF` trên `#7C4A1E` | **7,35 : 1** | AAA |
| Tag thêm (xanh lá bồ đề) | `#1D5636` trên `#E4F0E8` | **7,36 : 1** | AAA |
| Thông báo lỗi | `#9B1C1C` trên `#FDF2F2` | **7,44 : 1** | AAA |
| Viền / Viền focus bàn phím | `#DED5C5` / `#7C4A1E` (`2px solid`, `offset 2px`) | – | Rõ ràng |

### Bảng màu Phương án B – Thanh tịnh trắng tối giản

| Vai trò | Mã màu chữ / nền | Tỷ lệ tương phản | Chuẩn WCAG |
|---|---|---|---|
| Chữ chính trên thẻ | `#141A17` trên `#FFFFFF` | **17,65 : 1** | AAA |
| Chữ chính trên nền trang | `#141A17` trên `#F4F6F5` | **16,26 : 1** | AAA |
| Chữ phụ trên thẻ | `#4A5550` trên `#FFFFFF` | **7,76 : 1** | AAA |
| Chữ phụ trên nền trang | `#4A5550` trên `#F4F6F5` | **7,15 : 1** | AAA |
| Nút chính ("Mở", chip đang chọn) | `#FFFFFF` trên `#1B5E4A` | **7,65 : 1** | AAA |
| Tag thêm (vàng nghệ trầm) | `#7C4A0A` trên `#FEF3DC` | **6,71 : 1** | AA+ |
| Thông báo lỗi | `#991B1B` trên `#FEF2F2` | **7,60 : 1** | AAA |
| Viền / Viền focus bàn phím | `#D4DDD8` / `#1B5E4A` (`2px solid`, `offset 2px`) | – | Rõ ràng |

### Bảng màu 6 loại file (dùng chung cho cả hai phương án, tương phản ≥ 6,6:1)

| Loại (`FileKind`) | Nhãn | Chữ & Biểu tượng | Nền dịu | Tỷ lệ tương phản |
|---|---|---|---|---|
| `audio` | Nhạc | `#7A4212` | `#F5E9D6` | **6,69 : 1** |
| `video` | Video | `#8E2B22` | `#F6E6E4` | **6,89 : 1** |
| `image` | Ảnh | `#1E5636` | `#E4F0E8` | **7,35 : 1** |
| `pdf` | PDF | `#8B1E3F` | `#F4E4E8` | **7,26 : 1** |
| `doc` | Tài liệu | `#1E4A73` | `#E6EEF5` | **7,85 : 1** |
| `other` | Khác | `#4B463E` | `#ECE9E2` | **7,72 : 1** |

### Phông chữ, cỡ chữ, khoảng cách
- **Phông hệ thống**: `system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif` (hiển thị chuẩn dấu tiếng Việt, không tải tài nguyên ngoài).
- **Thang cỡ chữ**:
  - Tiêu đề trang (`h1`): `18–20 px` (`1.15rem`), `font-weight: 700`
  - Thân chữ & ô tìm kiếm: **`16 px`** (tránh iOS Safari tự zoom khi chạm vào ô nhập liệu, dễ đọc cho người lớn tuổi)
  - Tên file trên thẻ: `16 px`, `font-weight: 700`, `line-height: 1.35`
  - Metadata (dung lượng, đường dẫn, tag): `14 px` (`0.88rem`)
  - Ghi chú file lớn / chân trang: `13.5 px` (`0.84rem`)
- **Nhịp khoảng cách (4/8 px)**: padding ngoài `14 px` (mobile) / `20 px` (desktop ≥ 768 px), khoảng cách giữa các thẻ `12 px`, khoảng cách giữa các nút bấm `8 px`, chiều rộng tối đa nội dung `860 px` trên màn hình lớn (lưới 2 cột thẻ kết quả trên desktop ≥ 900 px để tận dụng không gian 1280 px).

---

## 4. Thiết kế chi tiết từng thành phần & sửa lỗi nhỏ

1. **Ô tìm kiếm (sửa lỗi 2 nút xóa)**:
   - Đổi `type="search"` thành `type="text" inputmode="search" enterkeyhint="search"` (kèm ẩn `::-webkit-search-cancel-button` để chắc chắn 100% không hiện nút xóa mặc định của trình duyệt).
   - Giữ duy nhất **1 nút xóa** dùng biểu tượng SVG `×` (`aria-label="Xóa từ khóa"`, vùng chạm 44 × 44 px), kèm biểu tượng kính lúp SVG bên trái và `<label class="sr-only" for="searchInput">` cho trình đọc màn hình.
2. **Thanh lọc Loại, Tag và Duyệt thư mục**:
   - Chip lọc loại vuốt ngang mượt không hiện thanh cuộn thô (`scrollbar-width: none`), nút bấm cao ≥ 40–44 px, trạng thái chọn nổi bật bằng `aria-pressed="true"`.
   - Nút **Thư mục** dùng SVG thư mục (thay hẳn emoji `📁` ở nút thư mục con trong `client.ts` bằng SVG thư mục để đúng chuẩn không dùng emoji làm icon).
3. **Thẻ kết quả**:
   - Phần trên: ảnh thu nhỏ `56 × 56 px` (bo góc 12 px, nền màu theo loại file; lỗi thì hiện SVG cùng tông màu loại file) + tên file + badge loại file có màu + dung lượng + đường dẫn thư mục.
   - Phần giữa: thẻ tag (`Tag tự động` màu nhấn dịu, `Tag thêm` màu phân biệt rõ).
   - Phần dưới: 2 nút **Mở** (nền màu nhấn chính, có icon SVG mở tab mới) và **Tải về** (nền phụ có viền rõ, có icon SVG tải xuống) chia đều 2 cột trên điện thoại (cao 44 px, khoảng cách 8 px). File > 100 MB giữ nguyên dòng chú thích nhỏ bên dưới.
4. **Trạng thái Đang tải / Lỗi / Không có kết quả / Chân trang**:
   - Đang tải: hộp thông báo `"Đang tải danh mục…"` + 3 thẻ khung xám tĩnh (chỉ dùng hiệu ứng mờ nhẹ, tắt hẳn khi `prefers-reduced-motion: reduce`).
   - Lỗi: hộp màu đỏ dịu dễ đọc + hướng dẫn cửa sổ ẩn danh + nút **Tải lại** cao 44 px.
   - Không có kết quả: biểu tượng kính lúp SVG + thông báo + nút **Xóa bộ lọc** cao 44 px.
   - Chân trang: đổi thành **`"Danh mục cập nhật lúc <updatedAt>"`** đúng yêu cầu brief.

---

## 5. Danh sách file tạo / sửa / xóa

### Tạo mới trong bước Plan (đã tạo)
- `docs/briefs/reports/K-mockups/option-a.html`, `option-a-375px.png`
- `docs/briefs/reports/K-mockups/option-b.html`, `option-b-375px.png`
- `docs/briefs/reports/K-plan.md` (file này)

### Sẽ sửa sau khi chủ dự án chọn phương án và duyệt
- `apps-script/src/web/index.html` – Cập nhật cấu trúc ngữ nghĩa (label ẩn cho ô tìm, `type="text" inputmode="search"`, SVG kính lúp & xóa, hộp hướng dẫn).
- `apps-script/src/web/styles.css` – Áp dụng toàn bộ design token của phương án được chọn, responsive 375 px & 1280 px, `focus-visible`, `prefers-reduced-motion`, không chứa `//`.
- `apps-script/src/web/client.ts` – Cập nhật `renderResultCard` (thêm badge màu theo loại file, bỏ emoji `📁` thay bằng SVG thư mục, giữ 100% `textContent`/`createElement`), cập nhật chân trang `"Danh mục cập nhật lúc …"`.
- `apps-script/__tests__/build.test.ts` (và `search-engine.test.ts` nếu cần) – Cập nhật kiểm tra chân trang `"Danh mục cập nhật lúc …"`, kiểm tra ô tìm kiếm không còn 2 nút xóa và không còn `//`.

### Tạo mới khi hoàn thành
- `docs/briefs/reports/K-screenshots/` – Ảnh chụp màn hình thật từ `dist/index.html` ở **375 px** và **1280 px** cho cả 4 trạng thái (đang tải, có kết quả, không có kết quả, lỗi).
- `docs/briefs/reports/K-report.md` – Báo cáo hoàn thành kèm bảng tỷ lệ tương phản.

### Không sửa
- Giữ nguyên tuyệt đối `apps-script/src/sync/`, `apps-script/src/sheet/`, `src/shared/`, `apps-script/build.mjs`.

---

## 6. Kế hoạch test & phần chủ dự án tự làm

### Test tự động
- Toàn bộ **116 test** hiện có phải qua (`npm run check`), bao gồm test XSS, test benchmark 20.000 dòng, test mô phỏng `HtmlService` xóa `//`, và test chạy thực tế trong `jsdom`.
- `npm run gas:build` phải qua không báo lỗi `//`.
- Chụp ảnh nghiệm thu bằng headless Edge ở 375 px và 1280 px cho 4 trạng thái lưu vào `docs/briefs/reports/K-screenshots/`.

### Phần chủ dự án tự làm (sau khi duyệt & code xong)
1. Chọn phương án (**A** hoặc **B**) và ghi quyết định **Dark mode (Có/Không)** vào `docs/briefs/reviews/K-review.md` với dòng đầu `TRẠNG THÁI: DUYỆT`.
2. Sau khi agent code xong, chạy:
   ```powershell
   npm run gas:deploy
   ```
3. Mở link web trên điện thoại để kiểm tra phần nhìn, độ dễ đọc và các chức năng tìm kiếm / lọc / Mở / Tải về.
