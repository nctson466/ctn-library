# Giao việc: Brief J [S3-0] – Script dọn kho trên máy

Dùng skill `ctn-workflow`. Mã việc: **J**.
Làm Brief J trong `docs/briefs/sprint-3-don-kho.md`, nhánh `feat/s3-0-prepare-library` từ `main`.

Lưu ý riêng:
- Đây là script chạy trên **Windows** của chủ dự án, xử lý dữ liệu thật 200 GB. An toàn quan trọng hơn tốc độ:
  mặc định chạy thử, không bao giờ xóa, có nhật ký và hoàn tác.
- **Không** chạy script lên `D:\CTN` hay thư mục nào của chủ dự án. Chỉ chạy trên thư mục thử trong thư mục tạm.
- Plan phải có: danh sách thư viện định dùng (tên, giấy phép, lý do), cách nhận diện mã tên file trong ZIP,
  định dạng `nhat-ky.jsonl` (ví dụ 2–3 dòng), và bảng "tiêu chí → test nào kiểm".
- Báo cáo `bao-cao.md` viết cho người không phải lập trình viên đọc.

Ghi plan vào `docs/briefs/reports/J-plan.md` rồi **dừng chờ chủ dự án duyệt** (file
`docs/briefs/reviews/J-review.md`).
