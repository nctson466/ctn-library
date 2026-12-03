TRẠNG THÁI: DUYỆT

# PM review – Plan Brief I (03/12/2026)

Plan tốt: dữ liệu gọn dạng tuple, dựng link trên trình duyệt, cache chia khối theo byte UTF-8, chỉ render 50 thẻ,
có duyệt thư mục và hộp hướng dẫn xin quyền. **Được code**, kèm 6 điểm bắt buộc dưới đây (không cần viết lại plan,
ghi cách xử lý từng điểm trong I-report.md).

## Điểm bắt buộc

### 1. Không chèn tên file bằng innerHTML (bảo mật)
Tên file, thư mục, tag do thành viên đặt khi upload. Một tên như `<img src=x onerror=...>.jpg` sẽ chạy mã trên
máy người xem nếu chèn bằng `innerHTML`.
- Mọi dữ liệu từ danh mục đưa vào trang bằng `textContent` / `createElement` / `setAttribute`.
  Chỉ biểu tượng SVG cố định trong code mới được dùng `innerHTML`.
- `id` chỉ được dùng trong link khi khớp `/^[A-Za-z0-9_-]+$/`, không khớp thì bỏ dòng đó.
- Test: dòng có tên chứa `<script>` / `<img onerror>` hiện ra đúng chữ, không tạo phần tử.

### 2. `getCatalog()` trả về một chuỗi JSON, không trả mảng lồng
`google.script.run` chuyển mảng lồng 20.000 × 7 rất chậm. Trả thẳng chuỗi JSON (chính là chuỗi đã ghép từ cache),
trình duyệt tự `JSON.parse`. Dạng: `{"v":1,"updatedAt":"…","rows":[[…]]}` (có `v` để sau này đổi định dạng).
Không cần `getCatalogChunk` lúc này.

### 3. Làm nóng cache ngay sau đồng bộ
Sau mỗi lượt gộp thành công (kể cả khi không có thay đổi), `runner.ts` đổi `CATALOG_CACHE_VERSION` **và** dựng sẵn
cache mới luôn. Như vậy người mở web không phải chờ đọc Sheet, và "Tag thêm" do admin gõ tay sẽ lên web trong vòng
1 giờ (lượt đồng bộ hằng giờ). Lỗi khi dựng cache chỉ ghi `console.warn`, không làm hỏng lượt đồng bộ.
Thêm mục menu **CTN → Làm mới trang web** (gọi cùng hàm) để admin thấy ngay Tag thêm vừa sửa
(cập nhật danh sách hàm toàn cục và test build).

### 4. Trạng thái đang tải / lỗi / không có kết quả
- Đang tải: hiện "Đang tải danh mục…" (khung xám), không để trang trắng.
- Lỗi `withFailureHandler`: "Không tải được danh mục, hãy tải lại trang." kèm nút Tải lại.
- Không có kết quả: "Không tìm thấy. Thử gõ ít chữ hơn hoặc bỏ bộ lọc." kèm nút Xóa bộ lọc.
- Hiện "Cập nhật lúc …" (lấy `updatedAt`) ở chân trang.

### 5. Nhãn Loại khớp đúng giá trị `kindFromName`
Lấy danh sách loại từ `src/shared` (không tự gõ lại), ánh xạ sang tiếng Việt: audio → Nhạc, video → Video,
image → Ảnh, pdf → PDF, doc → Tài liệu, other → Khác. Chip của loại không có file nào thì ẩn.

### 6. Giữ trạng thái tìm kiếm trên đường link
Ghi ô tìm, loại, tag, thư mục vào phần `#` của URL (ví dụ `#q=rung+chuong&k=audio`) để thành viên gửi link kết quả
cho nhau và bấm Quay lại trên điện thoại không mất bộ lọc. Web Apps Script chạy trong iframe: dùng
`google.script.history.replace` / `google.script.url.getLocation` thay cho `location.hash`.

## Góp ý nhỏ (nên làm)
- Sắp xếp kết quả: khi có từ khóa, kết quả khớp ở **tên** lên trước khớp ở thư mục/tag; không có từ khóa thì theo
  thư mục rồi tên (`localeCompare('vi')`).
- Nút Tải về: file > 100 MB Google sẽ hiện trang "không quét được virus", ghi một dòng nhỏ dưới nút cho file lớn:
  "File lớn: Google sẽ hỏi xác nhận trước khi tải."
- Kích thước hiển thị dạng `11,1 MB` (dấu phẩy kiểu Việt).

## Lưu ý deploy cho report
- `appsscript.json` đã có `webapp: USER_DEPLOYING / ANYONE` (ai đăng nhập Google cũng mở được web và thấy danh sách
  tên file; mở/tải file vẫn do quyền chia sẻ Drive quyết định). Ghi rõ điều này trong report để chủ dự án biết.
- Lần deploy đầu, Google có thể hỏi cấp quyền: hướng dẫn chủ dự án mở link web một lần bằng tài khoản chủ để cấp quyền.
- Ghi `deploymentId` vào README (không phải bí mật) để các lần sau dùng `--deploymentId`.
