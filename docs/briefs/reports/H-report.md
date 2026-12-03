# Báo cáo Brief H [S2-2] – Đồng bộ Drive → Sheet

Nhánh làm việc: `feat/s2-2-sync` (từ `main`, chưa merge).

## 1. Đã làm gì (danh sách commit)

- `e585aaf` `docs: add implementation plan for brief H` – Ghi plan `docs/briefs/reports/H-plan.md`.
- `81145d9` `docs: update brief H prompt` – Commit cập nhật `docs/briefs/prompts/H.md` của PM theo yêu cầu trong `H-review.md`.
- `bae1322` `feat: add text format and unprotected tag range helpers to sheet schema` – Thêm `HIDDEN_SCAN_SHEET`, `ITEM_STATUS`, cột `Ghi chú` ở cuối `Nhật ký`, hàm thuần `computeUnprotectedTagRange` & `computeTextFormatRanges`, tách hàm dùng chung `applySheetProtection` & `applyTextFormatting` trong `setup.ts`.
- `8ff85ef` `feat: implement pure drive sync, checkpoint, merge, and duplicate modules` – Các module thuần trong `apps-script/src/sync/`: `types.ts`, `state.ts` (`decideStart`, `shouldDeferMerge`, `withRetry`, `classifyRetryOutcome`, `SyncConfigError`, `formatVietnamTime`), `scan-sheet.ts` (`serializeScanBatch`, `deserializeScanFiles`, `deserializeQueueRows`, `isValidScanBoundary`), `scanner.ts` (`runScanStep`, `classifyDriveItem`), `merge.ts` (`mergeCatalog`, `splitCatalogColumns`, `isMassDeleteTriggered`), `duplicates.ts` (`buildDuplicateRows`).
- `a43352c` `feat: wire drive client, sync runner, CTN menu, and global build exports` – Lớp mỏng `drive-client.ts` (`verifyRootFolder`, `listFolderChildren` retry 1s/2s/4s), điều phối `runner.ts` (`runSyncImpl`, `installHourlyTriggerImpl`), cập nhật menu CTN trong `main.ts` và danh sách 7 hàm toàn cục trong `build.mjs`.
- `ca14ea3` `test: add unit tests for sync state, merge, duplicates, schema, and 20k checkpoints` – Bổ sung 22 test mới (nâng tổng số lên **92 test** trên 10 file test).

## 2. Tiêu chí nghiệm thu & 6 điểm bắt buộc từ PM review

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| `npm run check` qua (`typecheck` + `lint` + `format:check` + `test`) | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`: **92/92 test** qua trên 10 file test |
| `npm run gas:build` ra đủ 7 hàm toàn cục | Đạt | `apps-script/__tests__/build.test.ts` xác nhận `dist/Code.js` có đủ `onOpen`, `setupSheet`, `doGet`, `syncLibrary`, `syncLibraryConfirmMassDelete`, `continueSync`, `installHourlyTrigger` |
| Logic gộp: thêm / sửa / đánh dấu xóa / khôi phục / giữ nguyên `Tag thêm` / ngưỡng an toàn | Đạt | `apps-script/__tests__/merge.test.ts` (4 test): kiểm chứng đủ 2 khối cột không chứa `Tag thêm`, thêm mới ở cuối, cập nhật metadata, đánh dấu `"Đã xóa"`, khôi phục `"Đang có"`, chặn xóa khi > 20% hoặc > 200 file (vẫn thêm/cập nhật file khác, chỉ không đánh dấu xóa), cho phép khi `confirmMassDelete: true` |
| Đường dẫn & tag khớp bảng `brief-d-test-cases.md`, bỏ `isIgnoredFile`, giữ Google Docs | Đạt | `apps-script/__tests__/scanner.test.ts`: xác nhận `folder`, `autoTags`, bỏ `Thumbs.db` / `.ctn-partial` / Drive shortcut, giữ Google Docs (`kind = doc`, `md5 = ''`, `sizeBytes = 0`) |
| Test checkpoint 20.000 file giả cắt nhiều lượt = chạy 1 lượt | Đạt | `apps-script/__tests__/scanner.test.ts`: 20.000 file trên 40 thư mục (`pageSize = 250`, cắt ngẫu nhiên 1–5 trang/lượt, tuần tự hóa/giải tuần tự qua `_scan` mỗi lượt) cho kết quả quét và kết quả `mergeCatalog` giống hệt chạy 1 lượt (~960 ms) |
| Tab `Trùng lặp` theo `md5 + size`, sắp theo dung lượng dư giảm dần | Đạt | `apps-script/__tests__/duplicates.test.ts`: nhóm đúng, bỏ file không có MD5 / size = 0, sắp đúng theo dung lượng dư giảm dần |
| *[G-review]* Áp lại vùng mở khóa cột `Tag thêm` đến dòng cuối sau mỗi lần ghi `Danh mục` | Đạt | `computeUnprotectedTagRange` (`schema.test.ts`) + gọi `applySheetProtection(..., finalRowCount)` sau mỗi lần ghi trong `runner.ts` |
| *[H-review #1]* Định dạng văn bản thuần `@` trước và sau khi ghi (`Danh mục`, `_scan`, `Trùng lặp`) | Đạt | `computeTextFormatRanges` (`schema.test.ts`), `applyTextFormatting` trước/sau khi ghi trong `runner.ts` & `setup.ts`, và test các tên nguy hiểm (`001`, `1-2`, `=abc`, `=test.txt`, `+84912345678`, `- bài 1`, MD5 toàn số) trong `merge.test.ts` |
| *[H-review #2]* Lượt hằng giờ không phá lượt đang dở (`decideStart`: `fresh \| resume \| restartStale`) | Đạt | `state.test.ts`: `decideStart` nối tiếp khi ≤ 6 giờ, báo cảnh báo & dọn chạy lại khi > 6 giờ; `syncLibraryConfirmMassDelete()` bật cờ `confirmMassDelete` cho lượt đang dở rồi chạy tiếp |
| *[H-review #3]* Tách giai đoạn `phase: 'scan' \| 'merge'` (còn < 120s thì hẹn `continueSync` để gộp) | Đạt | `shouldDeferMerge` (`state.test.ts`) + nhánh `phase === 'merge'` trong `runner.ts` |
| *[H-review #4]* Lỗi API tạm thời retry 1s/2s/4s, giữ `_scan`, tăng `errorCount` tới 3 mới hủy; lỗi cấu hình dừng ngay | Đạt | `withRetry` & `classifyRetryOutcome` (`state.test.ts`), `verifyRootFolder` & `SyncConfigError` (`drive-client.ts`, `runner.ts`) |
| *[H-review #5]* Ghi `_scan` 1 lệnh `setValues` + xóa dư + `SpreadsheetApp.flush()` trước khi cập nhật `fileRowCount`, kiểm tra ranh giới dòng `fileRowCount + 1` khi resume | Đạt | `serializeScanBatch` & `isValidScanBoundary` (`state.test.ts`) + `writeScanProgress` trong `runner.ts` |
| *[H-review #6]* Nhật ký ghi tổng giây chạy cộng dồn, số lượt, số file đã quét | Đạt | Thêm cột `Ghi chú` ở cuối `LOG_HEADERS` (tương thích `reconcileHeaders`), ghi `Thời gian: <X>s \| Lượt: <turns> \| Đã quét: <N> file` |
| *[Góp ý nhỏ]* `continueSync` xóa trigger của chính nó ngay đầu lượt; thông báo kết thúc bằng `toast` ngắn | Đạt | `deleteContinueTriggers()` chạy ngay đầu `runSyncImpl` khi `isContinuation = true`; `showToast` hiển thị `"Đã đồng bộ: +X thêm, Y sửa, Z đánh dấu xóa"` |
| Chủ dự án thử thật với `CTN-Test` | Chờ chủ dự án tự thử | Xem mục 3 bên dưới |

## 3. Các bước để chủ dự án tự thử

### Chuẩn bị thư mục `CTN-Test` trên Google Drive
- Tạo một thư mục `CTN-Test` trên Google Drive với **ít nhất 6 file** (để bước xóa 1 file ở dưới không vượt ngưỡng an toàn 20%; nếu ít hơn 6 file thì dùng menu **"Đồng bộ và chấp nhận xóa hàng loạt"**).
- Nên đặt thêm bên trong `CTN-Test`:
  - 1 file tên `=test.txt` và 1 file tên `001` (để kiểm tra Sheet không biến tên thành công thức lỗi `#ERROR!` hay số `1`).
  - 1 thư mục con có file nhạc/ảnh/PDF và 1 file rác như `Thumbs.db` hoặc `abc.mp3.ctn-partial`.
- Mở thư mục `CTN-Test` trên trình duyệt, copy đoạn mã ID cuối đường link (`https://drive.google.com/drive/folders/<ID_Ở_ĐÂY>`).

### Đẩy code và chạy thử trên Google Sheet
1. Mở PowerShell tại thư mục dự án (`d:\Dev\AI\ctn-library`) và chạy:
   ```powershell
   npm run gas:push
   ```
2. Mở Google Sheet **"CTN – Danh mục"**, bấm **F5** để tải lại menu mới.
3. Vào tab **`Cấu hình`**, dán ID của `CTN-Test` vào ô **Giá trị** của dòng `ROOT_FOLDER_ID`.
4. Bấm menu **CTN → Đồng bộ ngay**:
   - Lần đầu có thể Google hỏi thêm quyền đọc Drive / gửi email → chọn tài khoản chủ dự án → **Cho phép**.
   - Chờ thông báo góc phải dưới `"Đã đồng bộ: +X thêm, ..."`.
5. Kiểm tra kết quả:
   - **Tab `Danh mục`**: số dòng `"Đang có"` bằng đúng số file trong `CTN-Test` (không có `Thumbs.db` / `.ctn-partial`); tên `=test.txt` và `001` hiển thị nguyên văn, không bị lỗi `#ERROR!` hay mất số `0`.
   - **Tab `Nhật ký`**: có 1 dòng ghi rõ thời gian bắt đầu/kết thúc, số thư mục, thêm/sửa/xóa và cột `Ghi chú` (`Thời gian: ...s | Lượt: ... | Đã quét: ... file`).
   - **Tab `Trùng lặp`**: nếu có 2 file giống hệt nhau trong `CTN-Test`, sẽ hiện nhóm trùng và dung lượng dư.
   - **Kiểm tra giữ `Tag thêm`**: gõ thử vài chữ vào cột **Tag thêm** ở một dòng vừa được thêm mới → chạy **CTN → Đồng bộ ngay** lại → chữ trong **Tag thêm** vẫn còn nguyên.
   - **Kiểm tra đổi tên thư mục**: đổi tên 1 thư mục trong `CTN-Test` trên Drive → chạy **CTN → Đồng bộ ngay** → cột `Thư mục` và `Tag tự động` tự đổi theo tên mới.
   - **Kiểm tra xóa file**: xóa 1 file trong `CTN-Test` (khi kho có ≥ 6 file) → chạy **CTN → Đồng bộ ngay** → dòng đó chuyển thành `"Đã xóa"` (không bị xóa mất dòng).
   - **Kiểm tra lịch hằng giờ**: bấm **CTN → Cài lịch đồng bộ hằng giờ** hai lần liên tiếp → lần 2 hiện thông báo đã cài trước đó (kiểm tra trong Apps Script → **Triggers** chỉ có đúng 1 trigger `syncLibrary`).

## 4. Quyết định kỹ thuật và lý do

- **Định dạng thời gian thuần `formatVietnamTime` (UTC+7 cố định)**: Việt Nam không có giờ mùa hè (DST), nên tự định dạng `yyyy-MM-dd HH:mm` theo UTC+7 giúp logic `scanner.ts` và `state.ts` chạy thuần trong Vitest mà không phụ thuộc `Utilities.formatDate`, đồng thời cho kết quả giống hệt Apps Script.
- **Gom nhóm cột liền kề trong `computeTextFormatRanges`**: thay vì gọi `setNumberFormat('@')` 9 lần rời rạc cho từng cột chữ trên `Danh mục`, hàm gom các cột chữ liền nhau thành 4 vùng (`1..6`, `8`, `10`, `12`) để giảm số lần gọi Sheets API.
- **Giữ nguyên cột `Tag thêm` tuyệt đối kể cả khi thứ tự cột thay đổi**: `splitCatalogColumns` tra cứu cột theo tên tiêu đề ở dòng 1 và tách dữ liệu thành `leftBlock` + `rightBlock` cho dòng cũ; dòng mới chỉ append ở cuối với ô `Tag thêm` rỗng.
- **Kiểm tra thư mục gốc bằng `Drive.Files.get` trước khi bắt đầu lượt mới**: phát hiện ngay `ROOT_FOLDER_ID` rỗng, sai ID, nằm trong thùng rác, không phải thư mục hoặc thiếu quyền (`SyncConfigError`) để dừng ngay và báo tiếng Việt rõ ràng thay vì retry vô ích.

## 5. Rủi ro hoặc việc còn dở

- Chưa chạy kiểm thử trực tiếp trên Google Sheet & Drive thật (`CTN-Test`) — cần chủ dự án đẩy code (`npm run gas:push`) và kiểm chứng theo mục 3.
- Số đo thời gian thực tế của pha `scan` và pha `merge` với 20.000 file trên Google Sheet thật chưa đo được trong môi trường local (sẽ thấy rõ ngay ở cột `Ghi chú` của tab `Nhật ký` khi chủ dự án chạy thử với kho lớn).
- Chưa có cơ chế tự động làm mới cache cho Web App (sẽ tích hợp ở Brief I khi triển khai `getCatalog()` + `CacheService`).
