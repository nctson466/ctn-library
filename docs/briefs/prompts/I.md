# Giao việc: Brief I [S2-3] – Web tìm kiếm

Dùng skill `ctn-workflow` và `ctn-apps-script`. Mã việc: **I**.
Điều kiện: Brief H đã được PM nghiệm thu và merge vào `main`.

Làm Brief I trong docs/briefs/sprint-2-apps-script.md, nhánh `feat/s2-3-web` từ `main`.

Lưu ý riêng:
- Giao diện tiếng Việt, ưu tiên điện thoại 375 px, không dùng framework UI (HTML + CSS + TypeScript thuần là đủ).
- Tìm kiếm dùng `normalize` trong `src/shared`; mọi từ người dùng gõ phải xuất hiện (khớp tiền tố) trong
  tên, thư mục, Tag tự động hoặc Tag thêm.
- Đo hiệu năng bằng test với 20.000 dòng giả và ghi số đo vào report.
- Report phải có hướng dẫn deploy lần đầu và cập nhật **giữ nguyên link web** (`clasp deploy --deploymentId`).

Ghi plan vào docs/briefs/reports/I-plan.md rồi dừng chờ PM review.
