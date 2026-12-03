# Báo cáo H-2 – Sửa sau nghiệm thu Brief H

Nhánh làm việc: `feat/s2-2-sync` (chưa merge vào `main`).

## 1. Đã làm gì (danh sách commit mới trên `feat/s2-2-sync`)

- `2442cad` `chore: enforce LF line endings` – Thêm `.gitattributes` (`* text=auto eol=lf`, `*.png binary`, `*.jpg binary`) và đặt `"endOfLine": "lf"` trong `.prettierrc`.
- `f3e710c` `docs: add PM acceptance for brief H` – Commit `docs/briefs/reviews/H-review.md` và `docs/briefs/prompts/H-2.md`.
- `fb77f9a` `fix: treat Drive rate-limit and list errors as transient` – Sửa phân loại lỗi tạm thời vs lỗi cấu hình trong `apps-script/src/sync/state.ts`, `runner.ts` và bổ sung test trong `apps-script/__tests__/state.test.ts`.

## 2. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| Lỗi 1: `403 User rate limit exceeded`, `rateLimitExceeded`, `quota`, `backendError`, `internal error`, `429/500/503` luôn là lỗi tạm thời; chỉ `verifyRootFolder` báo `SyncConfigError`; `listFolderChildren` thử lại mọi lỗi API | Đạt | Thêm `isTransientDriveError` trong `state.ts`; `isConfigOrPermissionError` loại trừ lỗi tạm thời (kể cả khi chứa `403`); `withRetry` chỉ bỏ qua retry với `SyncConfigError`; `runSyncImpl` chỉ đi nhánh lỗi cấu hình khi `err instanceof SyncConfigError` |
| Test cho Lỗi 1: `403 User rate limit exceeded` → thử lại; `SyncConfigError` → không thử lại; lỗi lạ → thử lại | Đạt | `apps-script/__tests__/state.test.ts` (13 test, thêm 2 test mới kiểm chứng đủ cả 3 trường hợp + nhóm `rate/quota/429/500/503`) |
| Lỗi 2: `.gitattributes` (`* text=auto eol=lf`, `*.png binary`, `*.jpg binary`), `"endOfLine": "lf"` trong `.prettierrc`, `git add --renormalize .`, `git status` sạch | Đạt | Đã commit `2442cad`, sau khi format LF và `git add --renormalize .`, `git status --short` hoàn toàn sạch (không dùng `git reset --hard` hay `git clean`) |
| Commit `docs/briefs/reviews/H-review.md` và `docs/briefs/prompts/H-2.md` | Đạt | Commit `f3e710c` (`docs: add PM acceptance for brief H`) |
| `npm run check` và `npm run gas:build` đạt | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run` (**94/94 test** trên 10 file test) và `npm run gas:build` đều qua |
| Không merge vào `main` | Đạt | Vẫn ở nhánh `feat/s2-2-sync` |

## 3. Các bước để chủ dự án tự thử

Giữ nguyên quy trình thử trên thư mục `CTN-Test` (tối thiểu 6 file, kèm `=test.txt` và `001`) trong mục 3 của `docs/briefs/reports/H-report.md`:
1. Chạy `npm run gas:push` để đẩy bản sửa mới nhất lên Apps Script.
2. Mở Google Sheet **"CTN – Danh mục"** → điền `ROOT_FOLDER_ID` của `CTN-Test` vào tab `Cấu hình` → bấm **CTN → Đồng bộ ngay** và kiểm tra các tình huống trong `H-report.md`.

## 4. Quyết định kỹ thuật và lý do

- Tách riêng `isTransientDriveError(err)` kiểm tra trước trong `isConfigOrPermissionError(err)` để ngay cả ở bước `verifyRootFolder`, nếu Google trả `403 User rate limit exceeded` thì cũng không bị gắn nhầm là `SyncConfigError` (sai ID/thiếu quyền).
- Trong `withRetry`, giữ điều kiện dừng sớm duy nhất là `err instanceof SyncConfigError` để mọi lỗi phát sinh trong `listFolderChildren` (bao gồm lỗi rate limit 403, lỗi 5xx hay lỗi mạng lạ) đều được thử lại theo backoff 1 s / 2 s / 4 s trước khi tăng `errorCount` ở mức lượt.

## 5. Rủi ro hoặc việc còn dở

- Phần thử thật trên Google Drive & Google Sheet (`CTN-Test`) vẫn chờ chủ dự án thực hiện trước khi PM merge `feat/s2-2-sync` vào `main`.
