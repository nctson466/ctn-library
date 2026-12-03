# Quy trình làm việc giữa Chủ dự án, PM (Claude) và Agent (Antigravity)

> Từ Brief J (03/12/2026), **chủ dự án tự viết file review** thay PM: xem `docs/briefs/HUONG-DAN-TU-DUYET.md`.
> Agent đọc review như cũ, không phân biệt ai viết.

PM không chạy được `agy`, nên mọi trao đổi giữa PM và agent đi qua **file trong repo**.
Chủ dự án chỉ cần gõ một câu cho agent và báo PM một chữ.

## Thư mục

| Đường dẫn | Ai viết | Nội dung |
|---|---|---|
| `docs/briefs/sprint-*.md` | PM | Đặc tả công việc (brief) và tiêu chí nghiệm thu |
| `docs/briefs/prompts/<MÃ>.md` | PM | Lệnh giao việc cho agent, kèm lưu ý riêng của lần đó |
| `docs/briefs/reports/<MÃ>-plan.md` | Agent | Implementation Plan |
| `docs/briefs/reviews/<MÃ>-review.md` | PM | Nhận xét plan hoặc nhận xét sau nghiệm thu; dòng đầu là `TRẠNG THÁI: DUYỆT` hoặc `TRẠNG THÁI: CẦN SỬA` |
| `docs/briefs/reports/<MÃ>-report.md` | Agent | Báo cáo khi xong việc (mẫu ở mục 7 AGENTS.md) |

`<MÃ>` là mã brief, ví dụ `G`, `H`, `I`; lần sửa thứ hai thêm hậu tố `-2`, ví dụ `G-2`.

## Vòng lặp một việc

```
1. Chủ dự án (trong agy):   Đọc và làm theo docs/briefs/prompts/G.md
2. Agent:                   ghi docs/briefs/reports/G-plan.md, rồi DỪNG chờ
3. Chủ dự án → PM:          "plan G xong"
4. PM:                      đọc plan, ghi docs/briefs/reviews/G-review.md (DUYỆT / CẦN SỬA)
5. Chủ dự án (trong agy):   PM đã review, đọc docs/briefs/reviews/G-review.md và làm tiếp
6. Agent:                   code, test, commit; ghi docs/briefs/reports/G-report.md
7. Chủ dự án → PM:          "G xong"
8. PM:                      kiểm tra code, chạy lại test, ghi review nghiệm thu;
                            nếu cần sửa thì viết docs/briefs/prompts/G-2.md
```

## Quy tắc cho agent

- Sau khi ghi plan: **không code** cho đến khi có file review với `TRẠNG THÁI: DUYỆT`.
- Review `CẦN SỬA`: sửa plan, ghi đè `<MÃ>-plan.md`, dừng chờ lại.
- Không xóa, không sửa file trong `docs/briefs/reviews/` và `docs/briefs/prompts/` (của PM).
- Commit plan, report cùng code trên nhánh của việc đó.
