# Báo cáo H-2 – Sửa sau nghiệm thu Brief H

Nhánh làm việc: `feat/s2-2-sync` (chưa merge vào `main`).

## 1. Đã làm gì (danh sách commit của H-2 trên `feat/s2-2-sync`)

- `2442cad` `chore: enforce LF line endings` – Thêm `.gitattributes` (`* text=auto eol=lf`, `*.png binary`, `*.jpg binary`) và đặt `"endOfLine": "lf"` trong `.prettierrc`.
- `f3e710c` `docs: add PM acceptance for brief H` – Commit `docs/briefs/reviews/H-review.md` và `docs/briefs/prompts/H-2.md`.
- `fb77f9a` `fix: treat Drive rate-limit and list errors as transient` – Sửa Lỗi 1: tách `isTransientDriveError`, chỉ `verifyRootFolder` ném `SyncConfigError`, `withRetry` & `runSyncImpl` thử lại mọi lỗi API không phải `SyncConfigError`.
- `f405c6a` `docs: update brief H review and H-2 prompt with CTN-Test findings` – Commit bản cập nhật kết quả thử thật `CTN-Test` và Lỗi 3–5 trong `H-review.md` & `H-2.md`.
- `abaf6c0` `fix: escape formula-prefixed text, format date columns as text, and normalize merge comparisons` – Sửa Lỗi 3, Lỗi 4, Lỗi 5 kèm test đầy đủ.

## 2. Tiêu chí nghiệm thu (Lỗi 1 – Lỗi 5)

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| **Lỗi 1**: `403 User rate limit exceeded`, `rateLimitExceeded`, `quota`, `backendError`, `internal error`, `429/500/503` luôn là lỗi tạm thời; chỉ `verifyRootFolder` báo `SyncConfigError`; `listFolderChildren` & `runSyncImpl` thử lại mọi lỗi không phải `SyncConfigError` | Đạt | `apps-script/__tests__/state.test.ts`: kiểm chứng `403 User rate limit exceeded` → thử lại, `SyncConfigError` → không thử lại, lỗi lạ → thử lại |
| **Lỗi 2**: `.gitattributes` (`* text=auto eol=lf`, `*.png binary`, `*.jpg binary`), `"endOfLine": "lf"` trong `.prettierrc`, `git add --renormalize .`, `git status` sạch | Đạt | Đã renormalize không dùng `git reset --hard` / `git clean`; `git status --short` hoàn toàn sạch |
| **Lỗi 3**: Hàm thuần `toSheetText` thêm `'` cho chuỗi bắt đầu bằng `=`, `+`, `-`, `@` ở `Danh mục`, `Trùng lặp`, `_scan`; đọc ngược `_scan` trả đúng tên gốc; tự sửa dòng `#NAME?` thành `=test.txt` | Đạt | `toSheetText` & `fromSheetText` trong `schema.ts` (`schema.test.ts`); kiểm tra round-trip `_scan` với `=test.txt`, `+84912345678`, `- bài 1`, `@abc` (`state.test.ts`); kiểm tra tự sửa `#NAME?` → `"'=test.txt"` (`merge.test.ts`) |
| **Lỗi 4**: Thêm `Sửa lần cuối` và `Lần quét` vào cột định dạng `@`; khi đọc `Danh mục`, ô kiểu `Date` (hoặc chuỗi `Date.toString()` bị hỏng cũ) đổi về `yyyy-MM-dd HH:mm` (giờ VN) trước khi gộp | Đạt | Cập nhật `CATALOG_TEXT_HEADERS` (`schema.test.ts`); `coerceExistingCell` trong `merge.ts` + test dòng `"Đã xóa"` chứa `Date` và chuỗi `Thu Dec 03 2026 ... (Giờ Đông Dương)` tự sửa về `2026-12-03 15:22` (`merge.test.ts`) |
| **Lỗi 5**: Cột `Sửa` chỉ đếm thay đổi thật trên 8 cột metadata/trạng thái (không tính `Lần quét`), chuẩn hóa số thập phân (`11.06` = `"11,06"` = `"11.06"`), ngày `Date`, chuỗi đã escape; gộp 2 lần liên tiếp cùng dữ liệu → `updated = 0` | Đạt | `normalizeCellForCompare` trong `merge.ts` + test gộp 2 lần liên tiếp cùng dữ liệu (có `Date`, `"11,06"`, `=test.txt`) trả `updated = 0` (`merge.test.ts`) |
| `npm run check` và `npm run gas:build` đạt | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run` (**98/98 test** trên 10 file test) và `npm run gas:build` đều đạt |
| Commit `H-review.md`, `H-2.md` và không merge vào `main` | Đạt | Đã commit đầy đủ trên nhánh `feat/s2-2-sync` |

## 3. Các bước để chủ dự án / PM tự thử lại trên `CTN-Test`

1. Chạy `npm run gas:push` để đẩy bản sửa mới lên Apps Script.
2. Mở Google Sheet **"CTN – Danh mục"** → bấm **CTN → Đồng bộ ngay** (lần 1 sau khi sửa):
   - Dòng `=test.txt` đang bị `#NAME?` tự động được sửa thành `=test.txt`.
   - Dòng `"Đã xóa"` có `Sửa lần cuối` bị chuỗi `Thu Dec 03 2026 ...` tự động được sửa về `yyyy-MM-dd HH:mm`.
3. Bấm **CTN → Đồng bộ ngay** thêm một lần nữa (không thay đổi gì trên Drive):
   - Tab `Nhật ký` ghi **0 thêm, 0 sửa, 0 đánh dấu xóa**.

## 4. Quyết định kỹ thuật và lý do

- **`coerceExistingCell` tự chữa cả `Date` lẫn chuỗi `Date.toString()` cũ**: ngoài việc đổi đối tượng `Date` từ `getValues()` về `yyyy-MM-dd HH:mm`, hàm còn nhận diện chuỗi ngày kiểu JavaScript đã lỡ bị ghi hỏng ở lần chạy trước (như `Thu Dec 03 2026 15:22:00 GMT+0700 (Giờ Đông Dương)`) để lần đồng bộ kế tiếp tự khôi phục sạch ngay cả trên các dòng `"Đã xóa"`.
- **`fromSheetText` chỉ bỏ dấu `'` khi đứng trước `=`, `+`, `-`, `@`**: đảm bảo tính 2 chiều khi test round-trip trong bộ nhớ (`serializeScanBatch` → `deserializeScanFiles`), đồng thời vẫn khớp hoàn toàn khi Google Sheets tự ẩn dấu `'` lúc trả dữ liệu từ `getValues()`.
- **`normalizeCellForCompare` cho `Kích thước (MB)`**: chuyển dấu `,` → `.` rồi quy về `Number(num.toFixed(2))` để khớp nhất quán giữa số `11.06`, chuỗi `"11.06"`, và chuỗi định dạng locale tiếng Việt `"11,06"`.

## 5. Rủi ro hoặc việc còn dở

- Chờ PM / chủ dự án chạy `npm run gas:push` và kiểm chứng lại trên `CTN-Test` (cùng bước cài lịch hằng giờ) trước khi merge `feat/s2-2-sync` vào `main`.
