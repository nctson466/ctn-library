TRẠNG THÁI: DUYỆT

# PM review – Plan Brief H (03/12/2026)

Plan tốt: tách lớp thuần / lớp Google API rõ ràng, `_scan` có cấu trúc hợp lý, ghi hai khối cột đúng skill, có áp lại
vùng mở khóa Tag thêm, có test checkpoint 20.000 file. **Được code**, nhưng phải làm thêm 6 điểm bắt buộc dưới đây
(không cần viết lại plan, ghi rõ cách xử lý từng điểm trong H-report.md).

Về `docs/briefs/prompts/H.md` đang sửa dở: đó là thay đổi của PM, hãy commit nó trong nhánh này
(`docs: update brief H prompt`).

## Điểm bắt buộc

### 1. Ghi chữ vào Sheet phải giữ nguyên dạng chữ (lỗi nghiêm trọng nếu bỏ qua)
`setValues` diễn giải chuỗi như người gõ tay: tên file `001.mp3` vẫn đúng, nhưng tên `001`, `1-2`, `=abc`, `+84...`,
`- bài 1`, MD5 toàn chữ số, ngày ISO… sẽ bị đổi thành số / ngày / công thức (công thức lỗi `#ERROR!`).
- Đặt định dạng văn bản thuần (`setNumberFormat('@')`) cho các cột chữ của tab Danh mục (Drive ID, Tên, Loại,
  Thư mục, Tag tự động, Tag thêm, MD5, Trạng thái, Link), cho toàn bộ tab `_scan` và các cột chữ của tab Trùng lặp,
  **trước khi** ghi. Áp lại đến dòng cuối sau mỗi lần ghi (giống vùng mở khóa).
- Thêm test thuần cho hàm tính vùng cần định dạng, và một test ghi chú rõ danh sách tên “nguy hiểm” ở trên.
- Kiểm tra thủ công: tạo trong `CTN-Test` một file tên `=test.txt` và một file tên `001` → Danh mục hiện đúng tên.

### 2. Không để lượt hằng giờ phá lượt quét đang dở
Khi một lượt quét lớn đang chờ `continueSync` (giữa hai lần chạy, khóa đã nhả), trigger hằng giờ hoặc người bấm
"Đồng bộ ngay" có thể gọi `syncLibrary()` và xóa sạch `_scan`.
- `syncLibrary()`: nếu `SYNC_STATE` đang tồn tại và chưa quá 6 giờ → **chạy tiếp** (gọi logic của `continueSync`),
  không bắt đầu lại. Quá 6 giờ → coi là kẹt: ghi cảnh báo vào Nhật ký, dọn `_scan` rồi bắt đầu lại.
- `syncLibraryConfirmMassDelete()` khi đang có lượt dở: bật cờ `confirmMassDelete` cho lượt đó rồi chạy tiếp.
- Có test thuần cho hàm quyết định (`decideStart(state, now)` → `fresh | resume | restartStale`).

### 3. Tách giai đoạn gộp khỏi giai đoạn quét
Nếu quét xong ở giây 260, việc đọc `_scan` 20.000 dòng + gộp + ghi Danh mục + Trùng lặp có thể vượt 6 phút.
- `SYNC_STATE` có trường `phase: 'scan' | 'merge'`. Quét xong mà còn < 120 giây → lưu `phase: 'merge'`, hẹn
  `continueSync`, lượt sau chỉ làm gộp.
- Ghi tên giai đoạn vào báo cáo thời gian thật khi chạy với 20.000 dòng giả (nếu đo được bằng script thử trên Sheet).

### 4. Lỗi API tạm thời: thử lại, không vứt cả lượt quét
Phương án "lỗi là dọn sạch `_scan`" làm mất hàng giờ quét chỉ vì một lỗi mạng.
- Mỗi lệnh `Drive.Files.list` thử lại tối đa 3 lần (chờ 1 s, 2 s, 4 s bằng `Utilities.sleep`).
- Vẫn lỗi → giữ nguyên `_scan` và hàng đợi, tăng `errorCount` trong `SYNC_STATE`, ghi Nhật ký, hẹn `continueSync`.
  `errorCount` đạt 3 → mới hủy lượt (dọn `_scan`, ghi cảnh báo, gửi email). Trong mọi trường hợp **không gộp gì**
  vào Danh mục khi lượt chưa quét xong (giữ đúng yêu cầu brief).
- Lỗi cấu hình (ROOT_FOLDER_ID trống / sai / không có quyền) → dừng ngay, thông báo dễ hiểu bằng tiếng Việt
  (toast khi chạy từ menu, Nhật ký khi chạy nền), không thử lại.

### 5. Ghi `_scan` và trạng thái theo thứ tự an toàn
- Mỗi lần lưu tiến độ: ghi **một** lệnh `setValues` gồm cả lô `'F'` mới và phần đuôi `'Q'` (đệm cho đủ số cột),
  xóa phần dư, `SpreadsheetApp.flush()`, rồi mới cập nhật `fileRowCount` trong `SYNC_STATE`.
- Đầu mỗi lượt chạy tiếp: kiểm tra dòng `fileRowCount + 1` là `'Q'` hoặc trống; nếu không khớp → coi `_scan` hỏng,
  xử lý như lượt kẹt ở điểm 2 (ghi cảnh báo, bắt đầu lại).

### 6. Nhật ký ghi rõ thời gian chạy và số lượt
Tài khoản Gmail thường chỉ có khoảng 90 phút chạy trigger mỗi ngày. Nếu kho thật cần 10 phút mỗi lượt đồng bộ thì
chạy hằng giờ sẽ vượt hạn mức. Để PM quyết định tần suất sau khi chạy thật:
- Cột "Cảnh báo" của Nhật ký (hoặc thêm cột cuối "Ghi chú" qua `reconcileHeaders`, chỉ thêm vào cuối) ghi:
  tổng giây đã chạy cộng dồn các lần, số lần chạy tiếp, số file đã quét.
- **Chưa** cần làm cấu hình tần suất; PM sẽ giao sau nếu cần.

## Góp ý nhỏ (nên làm)
- `continueSync` xóa trigger của chính nó ngay khi bắt đầu chạy (trigger một lần vẫn nằm lại trong danh sách).
- Khi bị chặn xóa hàng loạt: vẫn thêm file mới và cập nhật file đang có, chỉ không đánh dấu "Đã xóa" (đúng như plan,
  ghi rõ trong report).
- Thông báo kết thúc khi chạy từ menu bằng `toast` ngắn: "Đã đồng bộ: +X thêm, Y sửa, Z đánh dấu xóa".

## Lưu ý cho phần thử thật (mục 5 của plan)
Thư mục `CTN-Test` cần **ít nhất 6 file** để bước "xóa một file → Đã xóa" không chạm ngưỡng 20%. Nếu ít hơn,
ghi rõ trong hướng dẫn: dùng menu "Đồng bộ và chấp nhận xóa hàng loạt".

---

# Nghiệm thu code Brief H (03/12/2026) – CẦN SỬA (việc H-2)

PM đã clone sạch nhánh `feat/s2-2-sync` và chạy `npm ci` + `npm run check`: **92/92 test đạt**, build đủ 7 hàm.
Code bám sát plan và đủ 6 điểm bắt buộc. Còn 2 lỗi phải sửa trước khi merge, xem `docs/briefs/prompts/H-2.md`.
Phần thử thật trên `CTN-Test` vẫn chờ chủ dự án.

## Kết quả thử thật trên CTN-Test (PM thao tác giúp chủ dự án, 03/12/2026 15:23–15:25)
| Kiểm tra | Kết quả |
|---|---|
| Đồng bộ lần đầu: 186 file, 10 thư mục, 9 giây, không có file rác | Đạt |
| Tên `001` giữ nguyên | Đạt |
| Tên `=test.txt` | **Lỗi**: hiện `#NAME?` → lỗi 3 trong H-2 |
| Gõ "Tag thêm" rồi đồng bộ lại vẫn còn | Đạt |
| Đổi tên thư mục "Thử H" → "Thử H đổi tên": Thư mục và Tag tự động đổi theo | Đạt |
| Bỏ file `001` vào thùng rác → "Đã xóa", không mất dòng | Đạt, nhưng "Sửa lần cuối" bị hỏng → lỗi 4 |
| Nhật ký ghi thời gian, số file | Đạt, nhưng cột "Sửa" luôn = 186 → lỗi 5 |
| Cài lịch hằng giờ | Chưa thử (để sau khi sửa H-2, tránh tốn hạn mức) |

---

# Nghiệm thu H-2 (03/12/2026 15:34) – ĐẠT, merge vào main

- `npm run check` trên bản clone sạch: 98/98 test đạt.
- Thử thật trên `CTN-Test` sau `gas:push`:
  - `=test.txt` hiện đúng tên (dòng `#NAME?` cũ tự sửa) – Đạt
  - "Sửa lần cuối" của dòng "Đã xóa" tự sửa về `2026-12-03 15:22`, "Lần quét" của dòng đã xóa giữ nguyên – Đạt
  - Đồng bộ lần 2 không đổi gì: Nhật ký 0 thêm / 0 sửa / 0 xóa – Đạt
  - Cài lịch hằng giờ: lần 1 "Đã cài", lần 2 "đã được cài trước đó" – Đạt
- Ghi chú: lúc 15:33 ô `ROOT_FOLDER_ID` bị trống (không do code: setup chỉ thêm khóa thiếu). PM đã điền lại.
- Đã bỏ vào thùng rác các file thử `=test.txt`, `001` và thư mục "Thử H đổi tên"; lượt đồng bộ sau sẽ đánh dấu
  "Đã xóa".
