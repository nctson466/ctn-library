---
name: ctn-workflow
description: Quy trình nhận việc, lập plan, chờ PM duyệt và báo cáo trong dự án Kho tài nguyên CTN. Dùng mỗi khi được giao một file trong docs/briefs/prompts/.
---

# Nhận và làm một việc trong dự án CTN

1. **Đọc theo thứ tự:** `AGENTS.md` → `docs/WORKFLOW.md` → file prompt được giao → brief mà prompt nhắc tới →
   mọi file review cũ cùng mã trong `docs/briefs/reviews/` (nếu có).
2. **Tạo nhánh** theo prompt (mặc định `feat/<mã-việc>-<mô-tả-ngắn>` từ `main`). Kiểm tra `git status` sạch trước;
   nếu có file lạ chưa commit, liệt kê trong plan và hỏi, không tự xóa.
3. **Viết plan** vào `docs/briefs/reports/<MÃ>-plan.md` gồm:
   - Hiểu bài toán (2–3 câu) và các điểm brief chưa rõ (nếu có, nêu phương án mặc định).
   - Danh sách file tạo/sửa/xóa.
   - Thiết kế chính: cấu trúc dữ liệu, thuật toán, giới hạn nền tảng phải tính tới.
   - Kế hoạch test: test tự động nào chứng minh từng tiêu chí nghiệm thu.
   - Phần chủ dự án phải tự làm (lệnh cụ thể).
   Commit plan, rồi **dừng lại** và in: `Plan đã ghi ở docs/briefs/reports/<MÃ>-plan.md. Chờ PM review.`
4. **Chỉ code khi** có `docs/briefs/reviews/<MÃ>-review.md` với dòng đầu `TRẠNG THÁI: DUYỆT`.
   Làm theo mọi điểm trong review; điểm nào không làm được thì ghi lý do vào report, không lặng lẽ bỏ qua.
5. **Trong khi code:** commit nhỏ theo phần (chore/feat/test/docs), message tiếng Anh.
   Không đọc, in, ghi `.dev.vars`, `.clasprc.json`, `.clasp.json` hay token nào.
6. **Trước khi báo xong:** chạy `npm run check` (và `npm run gas:build` nếu có phần Apps Script). Tất cả phải qua.
   Đếm tổng số test.
7. **Viết report** vào `docs/briefs/reports/<MÃ>-report.md` theo mục 7 AGENTS.md:
   - Đã làm gì (danh sách commit).
   - Bảng tiêu chí nghiệm thu: đạt / chưa đạt + cách kiểm tra (tên test hoặc lệnh).
   - Các bước chủ dự án tự thử, viết như hướng dẫn cho người không rành lập trình.
   - Quyết định kỹ thuật tự đưa ra và lý do.
   - Rủi ro, việc còn dở.
   Commit report. **Không merge vào `main`** — PM nghiệm thu xong mới merge.
8. In ra màn hình: `Xong <MÃ>. Report ở docs/briefs/reports/<MÃ>-report.md.`
