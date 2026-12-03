# Hướng dẫn chủ dự án tự duyệt plan và nghiệm thu (từ Brief J)

Vòng lặp vẫn như `docs/WORKFLOW.md`, chỉ khác: **bạn** viết file review thay cho PM. Mỗi việc mất khoảng 15–30 phút.

## Bước 1 – Giao việc
Trong agy gõ: `Đọc và làm theo docs/briefs/prompts/J.md`. Agent ghi `docs/briefs/reports/J-plan.md` rồi dừng.

## Bước 2 – Duyệt plan (10 phút)
Mở `J-plan.md`, đánh dấu từng câu:

| Câu hỏi | Nếu "không" |
|---|---|
| Plan có nhắc đủ **từng yêu cầu** đánh số trong brief (J có 10 yêu cầu)? | Yêu cầu agent bổ sung yêu cầu số … |
| Có bảng "tiêu chí → test nào kiểm", mỗi tiêu chí nghiệm thu có ít nhất 1 test? | Yêu cầu thêm test cho tiêu chí … |
| Danh sách file sửa chỉ nằm trong phạm vi brief (J: `tools/prepare-library`, `package.json`, `README.md`)? | Yêu cầu bỏ phần ngoài phạm vi |
| Thư viện mới đều miễn phí (MIT, Apache, ISC, BSD)? | Yêu cầu đổi thư viện |
| Có chỗ nào agent **tự đổi** quyết định trong brief (ví dụ xóa thay vì di chuyển, giải nén đè)? | Yêu cầu làm đúng brief |
| Agent có hỏi câu nào cần bạn trả lời? | Trả lời trong file review |

Viết `docs/briefs/reviews/J-review.md` theo mẫu:

```markdown
TRẠNG THÁI: DUYỆT

# Review plan J (ngày …)
- (Ghi chú hoặc trả lời câu hỏi của agent, nếu có)
```
Nếu chưa ổn: dòng đầu `TRẠNG THÁI: CẦN SỬA`, liệt kê từng điểm cần sửa (mỗi điểm một dòng, nói rõ muốn gì).

Rồi gõ cho agent: `Đã review, đọc docs/briefs/reviews/J-review.md và làm tiếp`.

## Bước 3 – Nghiệm thu code (15 phút)
Agent ghi `docs/briefs/reports/J-report.md`. Bạn làm:

1. Chạy kiểm tra trên máy:
   ```powershell
   cd D:\Dev\AI\ctn-library
   git status            # phải sạch (không có file "M" lạ)
   git log --oneline -8  # thấy các commit của việc này
   npm ci
   npm run check         # phải báo toàn bộ test "passed"
   ```
2. Đọc bảng tiêu chí trong report: tiêu chí nào "Chưa đạt" hoặc không có cách kiểm tra rõ ràng → chưa nghiệm thu.
3. **Tự thử thật** theo mục "Chủ dự án tự thử" trong brief (với J: chạy trên **bản copy nhỏ** `D:\thu-don-kho`,
   không chạy trên `D:\CTN`):
   ```powershell
   npm run prepare-library -- --root "D:\thu-don-kho" --quarantine "D:\thu-don-kho-cach-ly"
   ```
   Mở `bao-cao.md` trong thư mục cách ly: tên tiếng Việt đọc được không? số liệu có hợp lý không?
   Chạy lại với `--apply`, xem thư mục; rồi chạy `--undo …nhat-ky.jsonl`, xem có về như cũ không.
4. Ghi kết quả vào cuối `docs/briefs/reviews/J-review.md`:
   ```markdown
   ---
   # Nghiệm thu J (ngày …) – ĐẠT
   - npm run check: … test đạt
   - Thử trên D:\thu-don-kho: (ghi ngắn điều đã thấy)
   ```
5. Đạt → gõ cho agent:
   `Chủ dự án đã nghiệm thu J (xem docs/briefs/reviews/J-review.md). Commit file review, merge nhánh vào main (--no-ff).`

## Viết brief sửa lỗi (khi chưa đạt)
Tạo `docs/briefs/prompts/J-2.md` (lần sau `J-3.md`), mỗi lỗi ghi 3 dòng:
```markdown
# Giao việc: J-2 – Sửa sau nghiệm thu J
Dùng skill `ctn-workflow`. Làm tiếp trên nhánh của việc J. Không cần plan; sửa xong ghi reports/J-2-report.md.

## Lỗi 1 – <tên ngắn>
- Làm gì: <lệnh hoặc thao tác>
- Mong đợi: <…>
- Thực tế: <… kèm ảnh chụp hoặc đoạn thông báo lỗi>
```
Gõ cho agent: `Đọc và làm theo docs/briefs/prompts/J-2.md`.

## Khi nào gọi PM (Claude)
- Một việc sửa **2 vòng** vẫn chưa đạt.
- Agent đề nghị đổi điều đã chốt (công nghệ, quyền, xóa dữ liệu).
- Trước khi chạy `--apply` trên toàn bộ `D:\CTN` (S3-1): gửi PM file `bao-cao.md` của lần chạy thử để đọc giúp.
- Bất cứ khi nào thấy lạ, hoặc agent làm gì ngoài brief.

## Tuyệt đối
- Không dán mật khẩu, token, nội dung `.clasprc.json` vào chat hay vào file.
- Không để agent chạy lệnh lên `D:\CTN` thật hoặc xóa file trên Drive.
- Sao lưu `D:\CTN` ra ổ cứng rời **trước** S3-1.
