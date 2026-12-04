# Báo cáo Brief J · [S3-0] – Công cụ dọn kho trên máy (`tools/prepare-library`)

Nhánh làm việc: `feat/s3-0-prepare-library` (từ `main`).

## 1. Đã làm gì (danh sách commit)

- `7080c02` `docs: add Brief J implementation plan for prepare-library tool`:
  - Lập kế hoạch thiết kế, danh sách thư viện MIT, định dạng `nhat-ky.jsonl` và bảng ánh xạ tiêu chí kiểm thử.
- `6d26ea2` `chore: add prepare-library dependencies and toolchain config`:
  - Thêm script `"prepare-library": "node tools/prepare-library/run.mjs"` vào `package.json`, cài đặt các thư viện mã nguồn mở giấy phép MIT (`yauzl`, `@types/yauzl`, `iconv-lite`, `fflate`), và mở rộng `tsconfig.json`, `vitest.config.ts`, `eslint.config.mjs` bao phủ `tools/**`.
- `95c5448` `feat(prepare-library): implement Windows library cleaner with cp1258 zip extraction and undo`:
  - **Mặc định chạy thử (`dry-run`), không bao giờ xóa dữ liệu gốc (`cli.ts`, `scanner.ts`)**: Chỉ khi truyền `--apply` mới thực hiện giải nén và di chuyển file sang `--quarantine`; từ chối chạy ngay nếu `--quarantine` hoặc `--report-dir` nằm bên trong `--root`.
  - **Giải nén ZIP an toàn & Giải mã tiếng Việt `cp1258` (`zip-handler.ts`, `zip-encoding.ts`)**:
    - Giải nén qua thư mục tạm `<tên>.ctn-partial`, kiểm tra khớp CRC32 và kích thước giải nén của từng file con rồi mới đổi sang tên thật; nếu trùng tên có sẵn thì thêm hậu tố ` (giai nen)`, ` (giai nen 2)`… tuyệt đối không ghi đè.
    - Nhận diện cờ UTF-8 (Bit 11); với ZIP cũ không cờ UTF-8, thử `utf-8`, `cp1258`, `cp437`, `windows-1252` và chuẩn hóa `.normalize('NFC')` (ghép đúng dấu thanh tổ hợp của Windows-1258), ghi rõ các ZIP phải đoán mã vào báo cáo để chủ dự án kiểm tra bằng mắt.
    - Chặn triệt để `zip-slip` (`..`, đường dẫn tuyệt đối, ổ đĩa `C:`), bỏ qua `.exe`/rác hệ thống nằm bên trong ZIP, và xếp ZIP hỏng / đặt mật khẩu / ZIP lồng nhau cùng các file nén **`.rar`, `.7z`** vào mục **"Cần xem tay"**.
  - **Cách ly file thực thi & rác hệ thống (`scanner.ts`, `win-fs.ts`)**: Chuyển 13 loại file thực thi (`.exe`, `.msi`, `.bat`, `.cmd`…), rác hệ thống (`isIgnoredFile`) và file khóa Office (`~$*`) vào `<quarantine>\<thời_điểm>\files\<đường_dẫn_tương_đối>`; hỗ trợ đường dẫn dài `\\?\` trên Windows và chuyển khác ổ đĩa (`EXDEV`: copy → kiểm tra khớp kích thước → xóa bản nguồn).
  - **Kiểm tra chỉ đọc & Báo cáo tiếng Việt dễ hiểu (`reporter.ts`)**: Băm MD5 theo luồng (sàng lọc trước theo kích thước file `> 0` trùng nhau để không phải đọc toàn bộ các file video lẻ hàng GB), phát hiện đường dẫn `> 240` ký tự, file `0 byte`, file `> 5 GB`, tên chưa chuẩn Unicode NFC, thư mục rỗng; xuất `bao-cao.md` (giới hạn 50 dòng/mục) và `chi-tiet.csv` (UTF-8 kèm BOM để mở thẳng bằng Excel tiếng Việt).
  - **Nhật ký `nhat-ky.jsonl` & Hoàn tác `--undo` (`journal.ts`)**: Ghi hai pha `intent` / `done` cho từng thao tác; `--undo` duyệt ngược từ cuối lên, trả file cách ly về chỗ cũ và chỉ xóa thư mục giải nén khi danh sách + kích thước file con còn khớp 100% lúc giải nén.
- `71efb76` `test(prepare-library): add unit, zip-slip, undo, and 5k-file benchmark tests`:
  - Bộ test tự động kiểm chứng toàn bộ 10 yêu cầu của Brief J hoàn toàn trong `os.tmpdir()`.
- `6584098` `docs: add Dọn kho guide in README and update J-plan.md`:
  - Bổ sung mục hướng dẫn từng bước **"Dọn kho trên máy trước khi đẩy lên Google Drive"** trong `README.md`.

## 2. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
| --- | --- | --- |
| `npm run check` đạt; không commit file ZIP lớn | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`: **133/133 test đạt**; toàn bộ ZIP mẫu sinh tự động bằng code trong RAM/`os.tmpdir()` |
| Từ chối chạy khi `--quarantine` hoặc `--report-dir` nằm trong `--root` | Đạt | `prepare-library.test.ts` (`rejects execution immediately when quarantine or report-dir is inside root`) |
| `dry-run` không đổi bất kỳ file nào (so ảnh chụp cây thư mục + MD5 trước/sau) | Đạt | `prepare-library.test.ts` (`dry-run leaves root directory tree 100% untouched...`) |
| `--apply` giải nén đúng, chuyển `.zip` gốc + `.exe` + rác (`Thumbs.db`, `~$*`) vào cách ly giữ đúng đường dẫn tương đối | Đạt | `prepare-library.test.ts` (`apply extracts valid ZIPs, decodes cp1258 Vietnamese names...`) |
| Không bao giờ ghi đè khi trùng tên (` (giai nen)`, ` (giai nen 2)`) | Đạt | `prepare-library.test.ts` (`never overwrites existing folders on name collision...`) |
| Chặn `zip-slip` (`..`, `/`, `C:`) & bỏ qua `.exe`/rác bên trong ZIP | Đạt | `prepare-library.test.ts` (`blocks zip-slip entries...` & `skips exe/junk inside ZIP`) |
| ZIP hỏng / có mật khẩu / lồng nhau & file `.rar`, `.7z` vào mục "Cần xem tay" | Đạt | `prepare-library.test.ts` (`classifies corrupted, password-protected, nested ZIPs, and .rar/.7z into Manual Review`) |
| Tên tiếng Việt trong ZIP không cờ UTF-8 (`cp1258`) giải mã đúng về NFC | Đạt | `prepare-library.test.ts` (`Bai-Giang-Vu-Lan.ZIP` tạo bằng byte CP1258 thực tế, giải mã ra đúng NFC tiếng Việt) |
| Chạy `--apply` 2 lần không làm gì thêm; phục hồi khi bị ngắt giữa chừng (`.ctn-partial`) | Đạt | `prepare-library.test.ts` (`is idempotent on 2nd run` & `recovers from interrupted .ctn-partial directories`) |
| `--undo` khôi phục đúng cây thư mục + MD5 ban đầu; bảo vệ thư mục giải nén nếu người dùng đã sửa/thêm file | Đạt | `prepare-library.test.ts` (`--undo restores exact tree + MD5` & `protects user-modified extracted folders on --undo`) |
| Hiệu năng: 5.000 file nhỏ + 20 ZIP chạy `dry-run` < 60 giây | Đạt | Đo thực tế trong test: **3,41 giây** (`< 60 giây`, nhanh gấp ~17 lần ngưỡng yêu cầu) |
| `README.md` có mục "Dọn kho" hướng dẫn từng bước cho chủ dự án | Đạt | Mục `## Dọn kho trên máy trước khi đẩy lên Google Drive` trong `README.md` |

## 3. Các bước để chủ dự án tự thử trên máy Windows (viết cho người không chuyên)

1. **Sao lưu trước tiên (quan trọng nhất)**: Cắm ổ cứng rời và copy nguyên thư mục `D:\CTN` sang ổ cứng rời để dự phòng an toàn 100%.
2. **Tạo thư mục diễn tập nhỏ**: Copy thử 1 thư mục nhỏ có chứa vài file `.zip` (ví dụ `D:\CTN\04. Đạo lý hay`) ra `D:\thu-don-kho`.
3. Mở PowerShell tại thư mục dự án `D:\Dev\AI\ctn-library`, cập nhật code mới nhất rồi chạy thử trên bản diễn tập:
   ```powershell
   # Bước A: Chạy thử (KHÔNG thay đổi bất kỳ file nào trong D:\thu-don-kho)
   npm run prepare-library -- --root "D:\thu-don-kho" --quarantine "D:\thu-don-kho-cach-ly"
   ```
4. Mở thư mục báo cáo vừa in trên màn hình (`D:\thu-don-kho-cach-ly\<ngày_giờ>\`):
   - Mở file **`bao-cao.md`** đọc bảng tóm tắt, kiểm tra các tên file tiếng Việt trong ZIP có hiển thị rõ chữ không, và xem mục **Cần xem tay** (nếu có `.rar`, `.7z` hoặc ZIP đặt mật khẩu).
   - Mở file **`chi-tiet.csv`** bằng Excel để xem danh sách đầy đủ từng dòng.
5. Chạy làm thật trên bản diễn tập và thử hoàn tác:
   ```powershell
   # Bước B: Làm thật trên thư mục diễn tập
   npm run prepare-library -- --root "D:\thu-don-kho" --quarantine "D:\thu-don-kho-cach-ly" --apply

   # Bước C: Thử hoàn tác (thay đúng tên thư mục ngày_giờ vừa in ra màn hình)
   npm run prepare-library -- --undo "D:\thu-don-kho-cach-ly\<ngày_giờ>\nhat-ky.jsonl"
   ```
   Kiểm tra `D:\thu-don-kho` đã quay trở lại đúng nguyên trạng ban đầu.
6. Khi đã hoàn toàn yên tâm, thực hiện **Bước A (chạy thử) → Đọc báo cáo → Bước B (`--apply`)** trên kho thật `D:\CTN` với `--quarantine "D:\CTN-cach-ly"`.

## 4. Quyết định kỹ thuật agent tự đưa ra và lý do

- **Đóng gói tự thân bằng `esbuild` sang CJS tạm (`run.mjs`)**: Trên máy Windows của chủ dự án, thư mục dự án nằm ở ổ `D:\` trong khi thư mục tạm `%TEMP%` nằm ở ổ `C:\`. Việc gom sẵn `yauzl` và `iconv-lite` vào gói CJS tạm khi chạy CLI giúp lệnh `npm run prepare-library` chạy trơn tru từ mọi ổ đĩa mà không bao giờ vướng lỗi tìm `node_modules`.
- **Sàng lọc nhóm cùng kích thước (`size > 0`) trước khi băm MD5 theo luồng**: Trên kho 200 GB có nhiều video bài giảng vài GB có kích thước độc nhất. Chỉ đọc luồng tính MD5 cho những nhóm có từ 2 file trở lên trùng đúng số byte giúp kết quả tìm trùng `(MD5 + kích thước)` chính xác tuyệt đối 100% mà tiết kiệm hàng chục phút đọc đĩa không cần thiết.
- **Đưa thêm `.rar` và `.7z` vào mục "Cần xem tay"**: Thực tế các kho tài liệu Windows tại Việt Nam thường có lẫn file nén WinRAR/7-Zip bên cạnh `.zip`. Phát hiện sớm trong báo cáo giúp chủ dự án giải nén bằng 7-Zip/WinRAR trên máy trước khi đẩy lên Drive.

## 5. Rủi ro hoặc việc còn dở

- Không còn việc dở trong phạm vi Brief J (`apps-script/` trên nhánh này được giữ nguyên không đụng tới theo đúng quy tắc phạm vi của Brief J).
- Các file nén `.rar` và `.7z` chỉ được liệt kê vào "Cần xem tay" chứ không tự giải nén (do định dạng RAR độc quyền không có bộ giải nén thuần JavaScript miễn phí ổn định như ZIP) — chủ dự án giải nén tay các file này bằng WinRAR / 7-Zip dựa theo danh sách báo cáo.
