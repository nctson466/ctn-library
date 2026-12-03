# Giao việc: Brief K – Làm đẹp giao diện web tìm kiếm (dùng skill UI/UX Pro Max)

Dùng skill `ctn-workflow`, `ctn-apps-script` và **`ui-ux-pro-max`**. Mã việc: **K**.
Nhánh `feat/k-web-ui` từ `main`. Chủ dự án tự duyệt plan và nghiệm thu (docs/briefs/HUONG-DAN-TU-DUYET.md).

## Mục tiêu
Trang web tìm kiếm (`apps-script/src/web/`) đang chạy đúng chức năng nhưng giao diện còn đơn giản.
Làm lại phần **nhìn** cho đẹp, dễ dùng trên điện thoại, **không đổi chức năng và không đổi dữ liệu**.

## Bối cảnh cho skill (dùng làm từ khóa khi chạy công cụ tìm của ui-ux-pro-max)
- Sản phẩm: thư viện tài nguyên nội bộ của một **đạo tràng Phật giáo** (nhạc, video, ảnh, PDF kinh, slide).
- Người dùng: thành viên đạo tràng mọi lứa tuổi, nhiều người lớn tuổi, chủ yếu dùng **điện thoại**.
- Cảm giác mong muốn: thanh tịnh, ấm áp, trang nghiêm, dễ đọc; không màu mè, không hiệu ứng nhiều.
- Gợi ý từ khóa: `buddhist temple library calm warm minimal accessible mobile search`.
- Ngôn ngữ giao diện: tiếng Việt (phông phải hiển thị đúng dấu tiếng Việt).

## Bước 1 – Hệ thống thiết kế (ghi vào plan, chưa code)
Chạy công cụ của skill để đề xuất hệ thống thiết kế, rồi chốt trong `docs/briefs/reports/K-plan.md`:
- Bảng màu (nền, chữ, màu nhấn, viền, màu cho 6 loại file), có **tỷ lệ tương phản** chữ/nền (≥ 4,5:1).
- Phông chữ và cỡ chữ (chữ thường ≥ 16 px trên điện thoại), khoảng cách, bo góc, đổ bóng.
- Bố cục thẻ kết quả, ô tìm kiếm, nút lọc loại, lọc tag, duyệt thư mục, trạng thái đang tải / lỗi / không có kết quả.
- **2 phương án** nhìn khác nhau (ví dụ "sáng – giấy cũ" và "trắng – tối giản"), mỗi phương án kèm 1 ảnh chụp
  màn hình 375 px (dựng bằng file HTML tĩnh với dữ liệu giả, lưu trong `docs/briefs/reports/K-mockups/`).
  Chủ dự án chọn 1 phương án trong file review.
- Có chế độ tối (dark mode) theo cài đặt máy hay không: đề xuất, để chủ dự án quyết.

Ghi plan rồi **dừng chờ duyệt**.

## Ràng buộc kỹ thuật (bắt buộc, không được bỏ)
1. **Không dùng framework UI, không thư viện CSS, không tải tài nguyên ngoài** (không Google Fonts, không CDN, không
   ảnh ngoài). Phông: dùng phông hệ thống (`system-ui, -apple-system, "Segoe UI", Roboto, "Noto Sans", sans-serif`).
   Biểu tượng: SVG viết sẵn trong code.
2. **Không được có chuỗi `//` trong `<script>` hoặc `<style>` sau khi build** (HtmlService xóa từ `//` đến hết dòng;
   build sẽ báo lỗi – xem I-3). Không đổi cơ chế kiểm tra này.
3. Giữ nguyên an toàn hiển thị: dữ liệu danh mục chỉ đưa vào trang bằng `textContent` / `createElement`
   (xem I-review điểm 1). Không thêm `innerHTML` cho dữ liệu.
4. Giữ nguyên chức năng và test hiện có: tìm không dấu, lọc loại/tag, duyệt thư mục, link trên `#`, Xem thêm 50,
   hạn chờ 1,5 s / 25 s, nút Mở / Tải về. Toàn bộ test cũ phải còn đạt.
5. Hiệu năng không được kém đi: 20.000 dòng vẫn mở < 4 s, gõ < 100 ms. Không hiệu ứng chạy liên tục;
   tôn trọng `prefers-reduced-motion`.
6. Trợ năng: vùng bấm ≥ 44 px, có viền focus rõ khi dùng bàn phím, `aria-label` cho nút chỉ có biểu tượng,
   ô tìm kiếm có nhãn.
7. Chỉ sửa `apps-script/src/web/**` (index.html, styles.css, client.ts, phần hiển thị) và test của web.
   Không sửa `sync/`, `sheet/`, `src/shared/`.

## Sửa luôn (lỗi nhỏ đã biết)
- Ô tìm kiếm hiện 2 nút xóa: chỉ giữ một.
- Chân trang ghi rõ "Danh mục cập nhật lúc …".

## Tiêu chí nghiệm thu
- [ ] `npm run check` đạt (toàn bộ test cũ + test mới nếu có); `npm run gas:build` không báo lỗi `//`.
- [ ] Ảnh chụp màn hình sau khi làm (375 px và 1280 px; đang tải, có kết quả, không có kết quả, lỗi) lưu trong
      `docs/briefs/reports/K-screenshots/`.
- [ ] Báo cáo có bảng tỷ lệ tương phản các cặp màu chính.
- [ ] Chủ dự án chạy `npm run gas:deploy`, mở link web trên điện thoại: đẹp, dễ đọc, mọi chức năng vẫn chạy.

Ghi report vào `docs/briefs/reports/K-report.md`.
