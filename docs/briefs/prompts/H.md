# Giao việc: Brief H [S2-2] – Đồng bộ Drive → Sheet

Dùng skill `ctn-workflow` và `ctn-apps-script`. Mã việc: **H**.
Điều kiện: Brief G đã được PM nghiệm thu và merge vào `main`.

Làm Brief H trong docs/briefs/sprint-2-apps-script.md, nhánh `feat/s2-2-sync` từ `main`.

Lưu ý riêng:
- Dữ liệu quét tạm (hàng đợi thư mục, các dòng đã thu) lưu ở tab ẩn `_scan`, không lưu trong PropertiesService
  (giới hạn khoảng 9 KB mỗi giá trị). Properties chỉ giữ trạng thái nhỏ: runId, thời điểm bắt đầu, giai đoạn.
- Khi ghi tab Danh mục, ghi hai khối cột tránh hẳn cột "Tag thêm" (xem skill mục 5).
- Có test checkpoint: dữ liệu giả 20.000 file, cắt ngẫu nhiên thành nhiều lượt, kết quả phải giống chạy một lượt.
- Sau mỗi lần ghi tab Danh mục, áp lại vùng mở khóa cột "Tag thêm" cho đến dòng cuối hiện tại
  (xem mục "Lưu ý chuyển sang Brief H" trong docs/briefs/reviews/G-review.md).
- Ngưỡng an toàn và email cảnh báo đọc từ tab Cấu hình (mặc định 20% và 200 file; email = chủ sở hữu script).

Ghi plan vào docs/briefs/reports/H-plan.md rồi dừng chờ PM review.
