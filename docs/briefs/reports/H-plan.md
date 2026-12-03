# Plan Brief H [S2-2] – Đồng bộ Drive → Sheet

## 1. Hiểu bài toán và các điểm làm rõ

### Hiểu bài toán
Xây dựng luồng đồng bộ một chiều (chỉ đọc Drive) từ thư mục gốc `CTN-Library` trên Google Drive vào Google Sheet `"CTN – Danh mục"`. Đồng bộ hỗ trợ kho lớn qua cơ chế lưu tiến độ (checkpoint) ở ~4,5 phút vào tab ẩn `_scan` + trigger chạy tiếp `continueSync`, gộp dữ liệu theo lô bằng hai khối cột tránh hẳn cột `Tag thêm` (kèm áp lại vùng mở khóa cột `Tag thêm` đến dòng cuối), kiểm soát an toàn xóa hàng loạt, xuất tab `Trùng lặp` + `Nhật ký`, và cài lịch đồng bộ hằng giờ có `LockService`.

### Ghi nhận trạng thái git trước khi tách nhánh
- Khi tách nhánh `feat/s2-2-sync` từ `main`, file `docs/briefs/prompts/H.md` đang có thay đổi chưa commit từ PM. Agent giữ nguyên không sửa/xóa; xin ý kiến PM/chủ dự án xem có commit file này không.

### Các điểm chi tiết và phương án mặc định
1. **Cấu trúc tab ẩn `_scan` (1 tab duy nhất, tránh giới hạn 9 KB của PropertiesService)**:
   - Lưu 2 loại dòng với cột đầu đánh dấu loại:
     - Dòng file đã quét (`'F'`): `['F', id, name, kind, folderPath, autoTags, sizeBytes, md5, modifiedTime]`
     - Dòng hàng đợi thư mục chưa quét xong (`'Q'`): `['Q', folderId, folderPath, pageToken]`
   - **Tối ưu I/O theo lượt (O(batch))**: các dòng `'F'` luôn nằm liên tục từ dòng `1..fileRowCount`, các dòng `'Q'` nằm ở phần đuôi `fileRowCount+1..lastRow`. Mỗi lượt `continueSync` chỉ đọc phần đuôi `'Q'`, quét thêm batch `'F'` mới và ghi đè từ dòng `fileRowCount+1` trở đi (xóa dòng dư nếu ngắn hơn), cập nhật `fileRowCount` vào Script Properties. Chỉ ở lượt cuối (khi hết `'Q'`) mới đọc toàn bộ `1..fileRowCount` để gộp vào `Danh mục`, rồi xóa sạch `_scan`.
   - Trạng thái lưu trong Script Properties (`SYNC_STATE`) chỉ là JSON nhỏ (< 500 bytes): `{ runId, startedAt, confirmMassDelete, foldersScanned, fileRowCount }`.
2. **Xử lý lỗi API giữa chừng**:
   - Bắt lỗi trong `runner.ts`: **không gộp bất kỳ thay đổi nào vào `Danh mục`**, ghi 1 dòng lỗi vào `Nhật ký` (cột `Cảnh báo`), xóa trigger `continueSync` cũ, xóa `SYNC_STATE` và dọn `_scan` để lần đồng bộ sau chạy lại sạch từ đầu.
3. **File đặc biệt trên Drive**:
   - Thư mục (`application/vnd.google-apps.folder`): đẩy vào hàng đợi để duyệt tiếp.
   - Shortcut (`application/vnd.google-apps.shortcut`): bỏ qua để tránh vòng lặp hoặc trùng lặp.
   - File Google Workspace gốc (`application/vnd.google-apps.*` trừ folder/shortcut): giữ lại với `kind = 'doc'`, `sizeBytes = 0` (hiển thị ô kích thước trống `''`), `md5 = ''`, link `https://drive.google.com/file/d/<id>/view`.
   - File bị bỏ qua theo `isIgnoredFile(name)`: bỏ qua hoàn toàn.
4. **Ngưỡng an toàn xóa hàng loạt**:
   - Đọc từ tab `Cấu hình`: `DELETE_THRESHOLD_PERCENT` (mặc định `20`), `DELETE_THRESHOLD_COUNT` (mặc định `200`), `ALERT_EMAIL` (để trống thì dùng `Session.getEffectiveUser().getEmail()`).
   - Khi `!confirmMassDelete` và số dòng `"Đang có"` bị mất trên Drive vượt `> 20%` số dòng đang có **hoặc** `> 200` file: **không** đánh dấu xóa các dòng đó (giữ nguyên `"Đang có"`), ghi cảnh báo vào tab `Nhật ký` (nêu rõ số file bị thiếu và hướng dẫn dùng menu "Đồng bộ và chấp nhận xóa hàng loạt"), và gửi email cảnh báo qua `MailApp.sendEmail` (dùng scope `script.send_mail` đã có sẵn, không thêm scope mới).
5. **Ghi hai khối cột tránh `Tag thêm` & áp lại vùng mở khóa**:
   - Tìm vị trí cột theo tiêu đề dòng 1 (không hard-code chỉ số). Chia cột `Danh mục` thành khối trái (trước `Tag thêm`) và khối phải (sau `Tag thêm`).
   - Dòng đã có: chỉ ghi khối trái và khối phải bằng 2 lệnh `setValues`, tuyệt đối không chạm cột `Tag thêm`. Dòng mới: append cuối bảng với ô `Tag thêm` để trống `''`.
   - Sau mỗi lần ghi `Danh mục`, gọi hàm dùng chung với `setupSheet()` để áp lại vùng mở khóa cột `Tag thêm` từ dòng 2 đến `Math.max(sheet.getMaxRows(), totalRows)` (đáp ứng lưu ý bắt buộc của PM trong `G-review.md`).
6. **Tab `Trùng lặp`**:
   - Tính từ các file `"Đang có"` có `md5 !== ''` và `sizeBytes > 0`, nhóm theo `md5 + sizeBytes`, chỉ giữ nhóm ≥ 2 file, sắp xếp theo `Dung lượng dư (MB) = (số bản - 1) * sizeBytes / 1024²` giảm dần. Ghi lại toàn bộ tab sau mỗi lượt gộp thành công.
7. **Không thêm OAuth scope mới**: `appsscript.json` đã đủ 6 scope tối thiểu.

## 2. Danh sách file tạo / sửa / xóa

### Tạo mới
- `apps-script/src/sync/types.ts` – Kiểu dữ liệu thuần cho quét, checkpoint, gộp, trùng lặp, cấu hình, nhật ký.
- `apps-script/src/sync/scanner.ts` – Bộ duyệt cây thư mục có checkpoint (thuần, nhận `listChildren` & `shouldStop` để test).
- `apps-script/src/sync/merge.ts` – Logic thuần gộp `Danh mục`, giữ nguyên `Tag thêm`, tách 2 khối cột, kiểm tra ngưỡng an toàn xóa.
- `apps-script/src/sync/duplicates.ts` – Logic thuần phát hiện nhóm trùng `md5 + size` và sắp theo dung lượng dư giảm dần.
- `apps-script/src/sync/drive-client.ts` – Lớp mỏng gọi `Drive.Files.list` (Advanced Drive Service v3).
- `apps-script/src/sync/runner.ts` – Điều phối `syncLibrary`, `syncLibraryConfirmMassDelete`, `continueSync`, `installHourlyTrigger` (`LockService`, `_scan`, `PropertiesService`, `ScriptApp`, `MailApp`, đọc/ghi Sheet theo lô).
- `apps-script/__tests__/merge.test.ts` – Test gộp, bảo toàn `Tag thêm`, ngưỡng an toàn xóa, tách 2 khối cột.
- `apps-script/__tests__/duplicates.test.ts` – Test nhóm trùng và sắp xếp dung lượng dư giảm dần.
- `apps-script/__tests__/scanner.test.ts` – Test quét đường dẫn/tag khớp `brief-d-test-cases.md` + test checkpoint **20.000 file giả** cắt ngẫu nhiên thành nhiều lượt.

### Sửa
- `apps-script/src/sheet/schema.ts` – Thêm `HIDDEN_SCAN_SHEET = '_scan'`, hằng trạng thái (`'Đang có'`, `'Đã xóa'`), hàm thuần `computeUnprotectedTagRange(headers, totalRows)`.
- `apps-script/src/sheet/setup.ts` – Tách hàm dùng chung `applySheetProtection(sheet, spec, headers)` sử dụng `computeUnprotectedTagRange` để `runner.ts` tái sử dụng sau khi ghi `Danh mục`.
- `apps-script/src/main.ts` – Thêm mục menu CTN ("Đồng bộ ngay", "Đồng bộ và chấp nhận xóa hàng loạt", "Cài lịch đồng bộ hằng giờ"); export 4 hàm tương ứng.
- `apps-script/build.mjs` – Bổ sung `syncLibrary`, `syncLibraryConfirmMassDelete`, `continueSync`, `installHourlyTrigger` vào `GLOBAL_FUNCTIONS`.
- `apps-script/__tests__/schema.test.ts` – Thêm test cho `computeUnprotectedTagRange`.
- `apps-script/__tests__/build.test.ts` – Kiểm tra đủ 7 hàm toàn cục trong `dist/Code.js`.

### Báo cáo
- `docs/briefs/reports/H-plan.md` (file này)
- `docs/briefs/reports/H-report.md` (sau khi hoàn thành)

### Không xóa file nào
Giữ nguyên toàn bộ `docs/` và `.agents/`.

## 3. Thiết kế chính

### Kiến trúc tách lớp thuần và lớp Google API
- **Lớp thuần (test 100% bằng Vitest)**:
  - `runScanStep(queue, listChildren, shouldStop)`: lấy lần lượt `(folderId, folderPath, pageToken)` từ đầu hàng đợi, gọi `listChildren`, phân loại folder (đẩy tiếp vào hàng đợi) / file hợp lệ (tính `kindFromName` hoặc `doc` với Google Workspace, tính `tagsFromPath`, bỏ qua `isIgnoredFile` và shortcut), kiểm tra `shouldStop()` sau mỗi trang API; trả `{ collectedFiles, remainingQueue, foldersScannedDelta, done }`.
  - `mergeCatalog(existingRows, scannedFiles, options)`: lập map theo `Drive ID`, tính dòng cập nhật (không đụng `Tag thêm`), dòng mới (thêm cuối), tập dòng bị thiếu → kiểm tra `isMassDeleteBlocked(...)` → trả `{ existingLeftBlock, existingRightBlock, appendedRows, stats, massDeleteBlocked, warning, activeFilesForDuplicates }`.
  - `buildDuplicateRows(files)`: nhóm theo `${md5}:${sizeBytes}`, lọc `count >= 2`, tính dung lượng dư MB, sắp giảm dần.
  - `computeUnprotectedTagRange(headers, totalRows)`: trả `{ startRow: 2, colIndex, numRows }` dựa theo vị trí tiêu đề `Tag thêm`.
- **Lớp Google API mỏng (`drive-client.ts`, `runner.ts`)**:
  - `LockService.getScriptLock().tryLock(0)` chống chạy chồng; nếu đang khóa thì thoát nhẹ nhàng.
  - `deadline = Date.now() + 270_000` (4,5 phút). Khi hết thời gian: lưu batch vào `_scan`, cập nhật `SYNC_STATE`, xóa trigger `continueSync` cũ rồi tạo trigger mới `after(60_000)`.
  - `installHourlyTrigger()`: duyệt `ScriptApp.getProjectTriggers()`, chỉ tạo `everyHours(1)` cho `syncLibrary` nếu chưa tồn tại.
  - Đọc `SpreadsheetApp.openById(spId)` (fallback `getActiveSpreadsheet()`) để trigger nền chạy được khi không có UI.

### Giới hạn nền tảng Apps Script đã tính tới
- Giới hạn 6 phút/lần chạy → tự dừng ở 4,5 phút (`270_000 ms`), checkpoint ra `_scan`, hẹn `continueSync` sau 1 phút.
- Giới hạn PropertiesService (~9 KB/giá trị) → chỉ lưu metadata nhỏ; toàn bộ danh sách file & hàng đợi nằm ở `_scan`.
- Giới hạn trigger (~20 trigger/script) → luôn xóa trigger `continueSync` cũ trước khi tạo mới; không tạo trùng trigger `syncLibrary` hằng giờ.
- Không gọi `getRange`/`getValue` trong vòng lặp → đọc/ghi theo lô (`getValues`/`setValues` 1 lần mỗi khối).

## 4. Kế hoạch test

| Tiêu chí nghiệm thu | Test / lệnh kiểm chứng |
|---|---|
| Logic gộp: thêm / sửa / đánh dấu xóa / khôi phục / giữ nguyên `Tag thêm` / ngưỡng an toàn | `apps-script/__tests__/merge.test.ts`: test đủ 6 kịch bản (thêm mới, sửa metadata, đánh dấu `"Đã xóa"`, khôi phục `"Đang có"`, tách 2 khối cột không chứa `Tag thêm`, chặn xóa khi > 20% hoặc > 200 file, cho phép xóa khi `confirmMassDelete: true`) |
| Đường dẫn & tag khớp bảng `brief-d-test-cases.md` | `apps-script/__tests__/scanner.test.ts`: dựng cây Drive giả từ các đường dẫn mẫu, xác nhận `folderPath`, `autoTags`, `kind`, bỏ qua `isIgnoredFile`, giữ Google Docs/Sheets/Slides (`kind = doc`) |
| Lưu tiến độ (checkpoint) 20.000 file giả | `apps-script/__tests__/scanner.test.ts`: tạo kho giả 20.000 file phân bổ qua nhiều thư mục, chạy 1 lượt liên tục và so sánh từng dòng với chạy cắt ngẫu nhiên thành nhiều lượt (mô phỏng hết giờ giữa trang và giữa thư mục) → kết quả giống hệt nhau |
| Áp lại vùng mở khóa cột `Tag thêm` đến dòng cuối | `apps-script/__tests__/schema.test.ts`: test `computeUnprotectedTagRange` khi số dòng tăng vượt `maxRows` ban đầu và khi cột `Tag thêm` nằm ở vị trí khác |
| Tab `Trùng lặp` theo `md5 + size`, sắp theo dung lượng dư giảm dần | `apps-script/__tests__/duplicates.test.ts`: test nhiều nhóm trùng, bỏ qua file không có MD5 / size = 0, kiểm tra thứ tự sắp xếp |
| Build đủ 7 hàm toàn cục & `npm run check` qua | `apps-script/__tests__/build.test.ts` + chạy `npm run check` và `npm run gas:build` |

## 5. Phần chủ dự án phải tự làm (sau khi duyệt và code xong)

1. Đẩy code mới lên Apps Script:
   ```powershell
   npm run gas:push
   ```
2. Mở Google Sheet **"CTN – Danh mục"**, vào tab **`Cấu hình`**, điền ID thư mục `CTN-Test` (lấy từ URL Drive `drive.google.com/drive/folders/<ID>`) vào dòng `ROOT_FOLDER_ID`.
3. Tải lại Sheet → vào menu **CTN → Đồng bộ ngay** (cấp quyền bổ sung nếu Google hỏi).
4. Kiểm chứng các tình huống trên `CTN-Test`:
   - Số dòng `"Đang có"` trong tab `Danh mục` = số file thật trên `CTN-Test` (trừ file bị bỏ qua); kiểm tra tab `Nhật ký` và `Trùng lặp`.
   - Gõ thử nội dung vào cột **Tag thêm** ở 1 dòng bất kỳ (kể cả dòng mới vừa thêm), chạy **CTN → Đồng bộ ngay** lại → xác nhận **Tag thêm** vẫn còn nguyên.
   - Đổi tên một thư mục trong `CTN-Test`, đồng bộ lại → xác nhận `Tag tự động` cập nhật theo tên mới.
   - Xóa một file trong `CTN-Test`, đồng bộ lại → xác nhận dòng đó đổi sang `"Đã xóa"` (không bị xóa mất dòng).
   - Thử **CTN → Cài lịch đồng bộ hằng giờ** (chạy 2 lần vẫn chỉ có 1 trigger trong Apps Script → Triggers).
