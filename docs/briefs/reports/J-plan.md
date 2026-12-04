# Plan Brief J · [S3-0] – Công cụ dọn kho trên máy (`tools/prepare-library`)

Nhánh làm việc: `feat/s3-0-prepare-library` (từ `main`).

## 1. Hiểu bài toán & Phương án mặc định cho các điểm chi tiết

### Hiểu bài toán
Xây dựng công cụ dòng lệnh chạy cục bộ trên máy Windows của chủ dự án (`npm run prepare-library -- ...`) để kiểm tra và dọn sạch kho tài nguyên `D:\CTN` (~200 GB) trước khi đồng bộ lên Google Drive: giải nén an toàn các file `.zip` (xử lý đúng tên tiếng Việt mã cũ như `cp1258`), di chuyển các file thực thi (`.exe`…), rác hệ thống và `.zip` gốc đã giải nén sang thư mục cách ly `--quarantine`, đồng thời xuất báo cáo dễ đọc (`bao-cao.md`, `chi-tiet.csv`) về file trùng MD5 và các vấn đề tên file. Công cụ ưu tiên an toàn dữ liệu tuyệt đối: **mặc định chỉ chạy thử (`dry-run`), không bao giờ xóa dữ liệu gốc, ghi nhật ký từng bước (`nhat-ky.jsonl`) và hỗ trợ hoàn tác (`--undo`)**.

### Các điểm chi tiết & phương án mặc định đề xuất
1. **Cách chạy TypeScript trực tiếp bằng `npm run prepare-library`**: Vì `src/shared/*` dùng câu lệnh `import` không kèm đuôi `.ts` (`moduleResolution: "Bundler"`), công cụ sẽ dùng một file khởi chạy mỏng `tools/prepare-library/run.mjs` gọi `esbuild` (có sẵn trong dự án) biên dịch nhanh trong bộ nhớ và thực thi trên Node 22/24 mà không cần cài thêm trình chạy ngoài.
2. **Bên trong ZIP có cả file hợp lệ lẫn file thực thi / rác hệ thống (Yêu cầu 3 & 4 & 5)**: Khi giải nén một file `.zip`, các file bình thường vẫn được giải nén ra thư mục đích; riêng các mục bên trong ZIP là file thực thi (`.exe`…), rác hệ thống (`Thumbs.db`, `~$*`…) hoặc mục vi phạm zip-slip thì **bỏ qua không ghi ra đĩa** và ghi rõ vào báo cáo + `chi-tiet.csv`. Nếu ZIP có chứa **ZIP con lồng bên trong** (`.zip` trong `.zip`), toàn bộ ZIP cha được giữ nguyên và đưa vào mục **"Cần xem tay"** (theo đúng Yêu cầu 3: *"ZIP có mật khẩu, hỏng, hoặc ZIP nằm trong ZIP: không giải nén, ghi vào mục Cần xem tay"*).
3. **Cấu hình `tsconfig.json` và `vitest.config.ts`**: Hiện hai file này chỉ quét `src/**` và `apps-script/**`. Đề xuất thêm `"tools/**/*.ts"` vào `tsconfig.json` và `'tools/**/*.test.ts'` vào `vitest.config.ts` để lệnh `npm run check` kiểm tra kiểu và chạy toàn bộ test của `tools/prepare-library/`.

---

## 2. Danh sách thư viện sử dụng (Miễn phí, không gọi mạng)

| Thư viện | Vai trò | Giấy phép | Lý do chọn |
| --- | --- | --- | --- |
| `yauzl` + `@types/yauzl` | `dependencies` / `devDependencies` | **MIT** | Đọc `.zip` theo từng mục (`lazyEntries: true`), không nạp cả file ZIP lớn vào RAM; hỗ trợ `decodeStrings: false` để lấy mảng byte thô của tên file, đọc cờ UTF-8 / cờ mật khẩu và kiểm tra CRC32. |
| `iconv-lite` | `dependencies` | **MIT** | Giải mã mảng byte tên file tiếng Việt trong các file ZIP cũ không bật cờ UTF-8 (`cp1258`, `cp437`, `windows-1252`) và chuẩn hóa về Unicode NFC. |
| `fflate` | `devDependencies` (chỉ dùng trong test) | **MIT** | Tự sinh nhanh các file ZIP mẫu ngay trong bộ nhớ khi chạy test (ZIP thường, ZIP lồng nhau, ZIP tên `cp1258`, ZIP hỏng CRC, ZIP có cờ mật khẩu, ZIP chứa `..`) mà không cần commit file `.zip` nhị phân lên Git. |

Các module chuẩn của Node 22 (`node:fs`, `node:path`, `node:crypto`, `node:stream`, `node:zlib`) được dùng cho duyệt cây thư mục, băm MD5 theo luồng (`createReadStream`), kiểm tra CRC32 (`zlib.crc32`) và thao tác file.

---

## 3. Danh sách file tạo / sửa / xóa

### Tạo mới
- `tools/prepare-library/run.mjs` – Điểm vào cho script `npm run prepare-library`, biên dịch nhẹ bằng `esbuild` và truyền nguyên `process.argv` vào CLI.
- `tools/prepare-library/src/cli.ts` – Phân tích tham số dòng lệnh (`--root`, `--quarantine`, `--apply`, `--undo`, `--no-hash`, `--report-dir`), kiểm tra an toàn đường dẫn trước khi chạy, in tóm tắt tiếng Việt ra màn hình.
- `tools/prepare-library/src/types.ts` – Kiểu dữ liệu cho cấu hình, kết quả quét, vấn đề phát hiện, mục báo cáo CSV/Markdown và dòng nhật ký `nhat-ky.jsonl`.
- `tools/prepare-library/src/win-fs.ts` – Tiện ích hệ thống file tương thích Windows: chuẩn hóa đường dẫn dài `\\?\`, kiểm tra thư mục con (`isSubPath` không phân biệt hoa/thường trên Windows), di chuyển an toàn cùng ổ (`rename`) hoặc khác ổ đĩa (`copyFile` → đối chiếu kích thước → `unlink`), dọn thư mục `.ctn-partial` dở dang của lần chạy bị ngắt trước đó.
- `tools/prepare-library/src/zip-encoding.ts` – Nhận diện cờ UTF-8 trong ZIP và thuật toán chấm điểm giải mã tên tiếng Việt (`UTF-8` / `cp1258` / `cp437` / `windows-1252` → `.normalize('NFC')`).
- `tools/prepare-library/src/zip-handler.ts` – Đọc kiểm tra trước (pre-scan) và giải nén an toàn qua thư mục tạm `<tên>.ctn-partial`, kiểm tra CRC32 từng file, chặn zip-slip, chặn ghi đè (` (giai nen)`, ` (giai nen 2)`…), bỏ qua mục thực thi/rác trong ZIP, phát hiện ZIP mật khẩu / hỏng / ZIP lồng nhau.
- `tools/prepare-library/src/scanner.ts` – Duyệt cây thư mục `--root`, phân loại hành động (cách ly thực thi, cách ly rác hệ thống & `~$*`, xử lý ZIP), băm MD5 theo luồng để tìm nhóm trùng (khi không bật `--no-hash`), kiểm tra đường dẫn > 240 ký tự, ký tự cấm, dấu cách/chấm cuối tên, file `0 byte`, file `> 5 GB`, tên chưa ở dạng Unicode NFC, và thư mục rỗng.
- `tools/prepare-library/src/journal.ts` – Ghi từng bước `intent` / `done` vào `nhat-ky.jsonl` và thực thi `--undo` từ cuối lên đầu (khôi phục file cách ly về chỗ cũ, kiểm tra khớp danh sách + kích thước trước khi xóa thư mục do script giải nén).
- `tools/prepare-library/src/reporter.ts` – Xuất báo cáo tiếng Việt cho người không chuyên đọc (`bao-cao.md`, giới hạn 50 dòng/mục) và `chi-tiet.csv` (UTF-8 có BOM `\uFEFF` để mở bằng Excel tiếng Việt không lỗi phông).
- `tools/prepare-library/__tests__/prepare-library.test.ts` – Bộ test tự động cho toàn bộ 10 yêu cầu và bài đo hiệu năng (5.000 file nhỏ + 20 ZIP < 60 giây).
- `docs/briefs/reports/J-plan.md` – Bản kế hoạch này.

### Sửa đổi
- `package.json` – Thêm script `"prepare-library": "node tools/prepare-library/run.mjs"` và 3 thư viện MIT ở mục 2 (`yauzl`, `iconv-lite`, `@types/yauzl`, `fflate`).
- `tsconfig.json` – Thêm `"tools/**/*.ts"` vào `include`.
- `vitest.config.ts` – Thêm `'tools/**/*.test.ts'` vào `test.include`.
- `README.md` – Thêm mục **"Dọn kho trên máy trước khi đẩy lên Drive"** hướng dẫn từng bước cho chủ dự án (sao lưu trước, chạy thử, đọc báo cáo, chạy `--apply`, hoàn tác `--undo`).

### Không đụng tới
- Giữ nguyên tuyệt đối `apps-script/**` và `src/shared/**` (chỉ import dùng lại `isIgnoredFile`, `kindFromName`, `normalize` từ `src/shared`). Không xóa file nào trong repo.

---

## 4. Thiết kế chi tiết đáp ứng đủ 10 yêu cầu của Brief J

### Yêu cầu 1 – Mặc định chạy thử (`dry-run`), `--apply` mới làm thật
- Khi không truyền `--apply`: script chỉ đọc thư mục `--root` (và đọc header bên trong các file `.zip` để tính trước số file/dung lượng sẽ giải nén, kiểm tra lỗi ZIP/mã tiếng Việt), sau đó tạo thư mục báo cáo (`--report-dir` hoặc `<quarantine>\<yyyy-MM-dd_HHmmss>\`) để ghi `bao-cao.md` và `chi-tiet.csv`. Cây thư mục `--root` không thay đổi bất kỳ byte hay timestamp nào.

### Yêu cầu 2 – Không bao giờ xóa file; chặn cách ly nằm trong `--root`
- Mọi file thực thi, rác hệ thống và `.zip` gốc sau khi giải nén thành công đều được **di chuyển** sang `<quarantine>\<thời_điểm>\files\<đường_dẫn_tương_đối>` (nếu trùng tên trong khu cách ly thì đánh hậu tố an toàn, không bao giờ ghi đè).
- Ngay khi khởi động, chuẩn hóa đường dẫn thực (`path.resolve`, trên Windows so sánh chữ thường không phân biệt hoa/thường): nếu `--quarantine` hoặc `--report-dir` trùng hoặc nằm bên trong `--root` (hoặc ngược lại `--root` nằm trong `--quarantine`), script báo lỗi tiếng Việt rõ ràng và dừng ngay với mã thoát `!== 0`.

### Yêu cầu 3 – Giải nén ZIP an toàn & Thuật toán nhận diện mã tên tiếng Việt
1. **Tên thư mục đích**: Cắt đuôi `.zip` (không phân biệt `.ZIP`, `.Zip`). Nếu tại cùng thư mục cha đã có file hoặc thư mục trùng tên `<tên>`, thử lần lượt `<tên> (giai nen)`, `<tên> (giai nen 2)`, `<tên> (giai nen 3)`… cho đến khi gặp tên chưa tồn tại — **tuyệt đối không ghi đè**.
2. **Thư mục tạm `.ctn-partial` & kiểm tra CRC32**:
   - Trước khi giải nén, duyệt toàn bộ danh mục mục lục (Central Directory) của ZIP:
     - Nếu ZIP lỗi cấu trúc / không mở được → xếp vào **"Cần xem tay (ZIP hỏng)"**.
     - Nếu bất kỳ entry nào bật cờ mã hóa mật khẩu (`(generalPurposeBitFlag & 0x1) !== 0`) → xếp vào **"Cần xem tay (ZIP có mật khẩu)"**.
     - Nếu bên trong có entry mang đuôi `.zip` → xếp vào **"Cần xem tay (ZIP lồng trong ZIP)"**, không giải nén.
   - Đồng thời, các file nén định dạng **`.rar` và `.7z`** trong kho cũng được tự động phát hiện và đưa vào mục **"Cần xem tay (File nén RAR/7z – nên giải nén tay)"** để không bị bỏ sót tư liệu khi đẩy lên Drive.
   - Khi giải nén thật (`--apply`): giải nén vào `<đích>.ctn-partial`. Với mỗi file con, vừa đọc luồng giải nén vừa tính `zlib.crc32(chunk, crc)` và đếm tổng số byte; nếu lệch `entry.crc32` hoặc lệch `entry.uncompressedSize` → hủy ngay giải nén ZIP đó, xóa thư mục tạm `<đích>.ctn-partial` do chính lượt đó tạo ra, giữ nguyên file `.zip` gốc tại chỗ và đưa vào **"Cần xem tay (lỗi CRC/dữ liệu hỏng)"**.
   - Chỉ khi tất cả các mục hợp lệ đã ghi xong và khớp CRC32 100%, mới đổi tên `<đích>.ctn-partial` → `<đích>`, rồi di chuyển file `.zip` gốc sang khu cách ly.
3. **Chặn "Zip Slip"**: Chuẩn hóa dấu gạch chéo `/` và `\`; nếu đường dẫn mục con rỗng, bắt đầu bằng `/` hoặc `\`, chứa ổ đĩa (`C:`), hoặc có bất kỳ đoạn nào là `..`, hoặc `path.resolve(partialDir, relEntryPath)` thoát ra ngoài `partialDir` → **bỏ qua mục đó** và ghi cảnh báo vào báo cáo.
4. **Mục thực thi / rác hệ thống bên trong ZIP**: Kiểm tra từng mục con với tập đuôi thực thi và `isIgnoredFile` / `~$*`; nếu trúng thì không trích xuất mục đó ra đĩa và ghi vào báo cáo (`chi-tiet.csv`: hành động `bo_qua_trong_zip`).
5. **Nhận diện mã tên file tiếng Việt trong ZIP (`zip-encoding.ts`)**:
   - Mở ZIP với `decodeStrings: false` để nhận `rawFileName: Buffer`.
   - **Trường hợp 1**: Cờ UTF-8 bật (`(generalPurposeBitFlag & 0x0800) !== 0`) → giải mã bằng UTF-8, chuẩn hóa `.normalize('NFC')`, đánh dấu `guessed = false`.
   - **Trường hợp 2**: Cờ UTF-8 tắt và mọi byte đều là ASCII (`0x20..0x7E`) → dùng ASCII, `guessed = false`.
   - **Trường hợp 3**: Cờ UTF-8 tắt và có byte `>= 0x80` (`guessed = true` → bắt buộc ghi vào báo cáo để chủ dự án kiểm mắt):
     - Nếu toàn bộ các tên mục trong ZIP đều đi qua `new TextDecoder('utf-8', { fatal: true })` hợp lệ (trường hợp phần mềm nén trên macOS/Linux ghi UTF-8 nhưng quên bật Bit 11) → dùng `utf-8 (đoán)`.
     - Ngược lại, giải mã toàn bộ các tên mục trong ZIP theo 3 bảng mã ứng viên đúng thứ tự: **`cp1258`** → **`cp437`** → **`windows-1252`**, sau đó gọi `.normalize('NFC')` (rất quan trọng với `cp1258` vì `cp1258` lưu dấu sắc/huyền/hỏi/ngã/nặng dưới dạng ký tự tổ hợp đi sau nguyên âm).
     - Chấm điểm tổng các tên mục của ZIP trên từng bảng mã:
       - `+4 điểm` cho mỗi ký tự chữ cái tiếng Việt có dấu hợp lệ (`àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđ` hoa/thường).
       - `+1 điểm` cho chữ cái ASCII, chữ số, khoảng trắng, dấu câu thông dụng trong tên file (`._-()[]`).
       - `-20 điểm` cho ký tự lỗi `U+FFFD` hoặc ký tự điều khiển (`0x00..0x1F`, `0x7F..0x9F`).
       - `-6 điểm` cho ký tự vẽ khung / khối đồ họa của DOS `cp437` (`░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀`) hoặc ký tự tiền tệ/ký hiệu hiếm gặp khi giải mã sai tiếng Việt (`¤¦¨ª«¬®¯±²³µ¶¸¹º»¼½¾¿×÷`).
     - Chọn bảng mã có tổng điểm cao nhất (nếu bằng điểm nhau, ưu tiên theo thứ tự `cp1258` → `cp437` → `windows-1252`). Cuối cùng làm sạch các ký tự cấm của Windows nếu có để không lỗi khi tạo file.

### Yêu cầu 4 – Cách ly file thực thi
- Các file có đuôi (không phân biệt hoa/thường): `.exe`, `.msi`, `.bat`, `.cmd`, `.com`, `.scr`, `.vbs`, `.ps1`, `.jar`, `.apk`, `.dll`, `.lnk`, `.url` → di chuyển sang khu cách ly giữ nguyên đường dẫn tương đối.

### Yêu cầu 5 – Cách ly rác hệ thống & báo cáo thư mục rỗng
- Các file khớp `isIgnoredFile(name)` (từ `src/shared/files.ts`: `desktop.ini`, `Thumbs.db`, `Folder.jpg`, `AlbumArtSmall.jpg`, `.DS_Store`, `*.ctn-partial`) và các file khóa tạm của Microsoft Office có tên bắt đầu bằng `~$` (`~$*.docx`, `~$*.xlsx`, `~$*.pptx`…) → di chuyển sang khu cách ly.
- Các thư mục vốn đã rỗng hoặc trở nên rỗng sau khi cách ly file rác/thực thi: **chỉ liệt kê trong báo cáo, không xóa**.

### Yêu cầu 6 – Các vấn đề chỉ báo cáo, không tự sửa
1. **Nhóm file trùng** theo `MD5 + kích thước` (trên các file còn lại trong kho, gồm cả file vừa giải nén ở `--apply`; đọc từng file bằng luồng `fs.createReadStream` 64 KB/khối đưa vào `crypto.createHash('md5')`, tuyệt đối không dùng `readFileSync` nạp cả file video vài GB vào RAM; bỏ qua bước băm khi có cờ `--no-hash`).
2. **Đường dẫn dài** `> 240` ký tự; tên file/thư mục có **khoảng trắng hoặc dấu chấm ở cuối**; tên chứa ký tự không hợp lệ trên Windows/Drive (`< > : " | ? *`).
3. **File `0 byte`** và **file lớn `> 5 GB`** (`5 * 1024^3` byte).
4. **Tên chưa chuẩn Unicode NFC** (`name !== name.normalize('NFC')`): ghi rõ cả tên gốc (NFD) và tên đề xuất (NFC).

### Yêu cầu 7 – Báo cáo tiếng Việt dễ đọc (`bao-cao.md` & `chi-tiet.csv`)
- `bao-cao.md`: Viết bằng ngôn ngữ tự nhiên, rõ ràng cho người không rành lập trình:
  - Bảng tóm tắt đầu trang: Chế độ chạy (`CHẠY THỬ – chưa thay đổi file` hoặc `LÀM THẬT`), Tổng số file & tổng dung lượng theo từng loại (`Nhạc`, `Video`, `Ảnh`, `PDF`, `Tài liệu`, `Khác` từ `kindFromName`), Số ZIP sẽ/đã giải nén & dung lượng tăng thêm sau giải nén, Số ZIP cần xem tay, Số file thực thi & rác hệ thống cách ly, Số nhóm file trùng & dung lượng dư có thể tiết kiệm.
  - Các mục chi tiết theo Yêu cầu 3–6 (mỗi danh sách nếu dài quá 50 dòng chỉ hiện 50 dòng đầu kèm dòng nhắc *"Xem đầy đủ N dòng trong file chi-tiet.csv"*).
- `chi-tiet.csv`: Mở đầu bằng UTF-8 BOM (`\uFEFF`), escape dấu `"` chuẩn RFC 4180, gồm đúng 5 cột:
  `loai,duong_dan,kich_thuoc,hanh_dong,ghi_chu`.
- Màn hình console: In tiến độ gọn gàng, bản tóm tắt cuối buổi và đường dẫn đầy đủ tới `bao-cao.md`, `chi-tiet.csv` (và `nhat-ky.jsonl` khi `--apply`).

### Yêu cầu 8 – Định dạng `nhat-ky.jsonl` và cơ chế Hoàn tác (`--undo`)
Khi chạy `--apply`, mỗi bước thay đổi đĩa đều ghi **trước khi làm (`intent`)** và **sau khi hoàn tất (`done`)** vào `<report-dir>\nhat-ky.jsonl`.

**Ví dụ 3 dòng thực tế trong `nhat-ky.jsonl`:**
```jsonl
{"seq":1,"ts":"2026-12-05T10:30:12.104Z","phase":"intent","op":"quarantine_move","src":"D:\\CTN\\00. Common\\Thumbs.db","dest":"D:\\CTN-cach-ly\\2026-12-05_103012\\files\\00. Common\\Thumbs.db","size":24576}
{"seq":1,"ts":"2026-12-05T10:30:12.118Z","phase":"done","op":"quarantine_move","src":"D:\\CTN\\00. Common\\Thumbs.db","dest":"D:\\CTN-cach-ly\\2026-12-05_103012\\files\\00. Common\\Thumbs.db","size":24576}
{"seq":2,"ts":"2026-12-05T10:30:14.502Z","phase":"done","op":"extract_zip","zipSrc":"D:\\CTN\\04. Đạo lý hay\\Bai-giang.zip","zipQuarantineDest":"D:\\CTN-cach-ly\\2026-12-05_103012\\files\\04. Đạo lý hay\\Bai-giang.zip","zipSize":1048576,"extractedDir":"D:\\CTN\\04. Đạo lý hay\\Bai-giang","extractedFiles":[{"relPath":"01. Bài giảng.pdf","size":1280400},{"relPath":"02. Tóm tắt.docx","size":45200}]}
```
*(Trước dòng `seq: 2` `"phase": "done"` cũng có dòng `seq: 2` `"phase": "intent"` ghi nhận bắt đầu giải nén).*

**Thuật toán `--undo <đường-dẫn-nhat-ky.jsonl>`**:
1. Đọc toàn bộ các bản ghi `"phase": "done"` (và kiểm tra cả các `intent` dở dang nếu lượt trước bị tắt máy đột ngột để dọn `.ctn-partial` nếu còn sót), duyệt ngược **từ dòng cuối về dòng đầu**:
2. Với `op === "quarantine_move"`: nếu `dest` tồn tại và `src` chưa tồn tại → tạo lại thư mục cha (nếu cần) và di chuyển `dest` về lại đúng `src`; nếu `src` đã có file mới do người dùng đặt vào → **không ghi đè**, bỏ qua và báo cảnh báo.
3. Với `op === "extract_zip"`:
   - Khôi phục `zipQuarantineDest` về lại `zipSrc` (nếu `zipSrc` chưa có file khác chiếm chỗ).
   - Đối chiếu thư mục `extractedDir`: duyệt thực tế toàn bộ file đang có trong `extractedDir`. **Chỉ khi** tập hợp đường dẫn tương đối và `size` của từng file khớp 100% với `extractedFiles` lúc giải nén (nghĩa là người dùng chưa sửa, chưa thêm file riêng vào thư mục đó) thì mới xóa thư mục `extractedDir`. Nếu không khớp → giữ nguyên `extractedDir` và in cảnh báo rõ ràng để chủ dự án tự kiểm tra.

### Yêu cầu 9 – Chạy lại an toàn (Idempotent) & Phục hồi sau ngắt quãng
- Chạy `--apply` lần 2 trên cùng `--root`: các file `.zip` đã giải nén và `.exe`/rác của lần 1 đã nằm ở `--quarantine` nên lần 2 không đụng lại thư mục đã giải nén, không sinh thêm thư mục `(giai nen)`.
- Nếu lần chạy trước bị mất điện/tắt cửa sổ khi đang giải nén dở vào `<tên>.ctn-partial`: đầu lượt `--apply` sau, khi gặp thư mục có đuôi `.ctn-partial` đi kèm file `<tên>.zip` gốc vẫn còn nguyên tại chỗ, script tự dọn sạch thư mục tạm `.ctn-partial` dở dang đó rồi giải nén lại từ đầu an toàn.

### Yêu cầu 10 – Tương thích hoàn toàn với Windows
- Hàm `toFsPath(p)` trên `process.platform === 'win32'`: tự thêm tiền tố `\\?\` (hoặc `\\?\UNC\` cho đường dẫn mạng) khi đường dẫn tuyệt đối dài `>= 240` ký tự để các hàm `fs` của Node đọc/di chuyển không bị lỗi `ENAMETOOLONG` / `MAX_PATH`.
- Di chuyển file (`safeMoveFile(src, dest)`): thử `fs.promises.rename`; nếu gặp lỗi khác ổ đĩa `EXDEV` (ví dụ chuyển từ `D:\CTN` sang ổ cứng rời `E:\CTN-cach-ly`), tự động `copyFile` (cờ `COPYFILE_EXCL` chống ghi đè) → `stat` kiểm tra `dest.size === src.size` → mới `unlink(src)`.

---

## 5. Kế hoạch kiểm thử (Bảng ánh xạ Tiêu chí nghiệm thu → Test tự động)

Toàn bộ test nằm tại `tools/prepare-library/__tests__/prepare-library.test.ts`, chỉ tạo dữ liệu thử trong `os.tmpdir()` (`fs.mkdtemp`) và tự dọn sau mỗi bài test, tự tạo ZIP mẫu bằng code (`fflate` / byte buffer):

| Tiêu chí nghiệm thu trong Brief J | Tên bài test tự động kiểm chứng |
| --- | --- |
| `npm run check` đạt; không commit file ZIP lớn | Chạy `npm run check` (`tsc` + `eslint` + `prettier` + `vitest`); mọi ZIP tạo động trong RAM/tmpdir |
| **Dry-run không đổi gì** (so ảnh chụp cây thư mục trước/sau) | `dry-run leaves root directory tree, file contents, and structure 100% untouched while generating bao-cao.md and chi-tiet.csv` |
| **Apply giải nén đúng**, ZIP gốc + `.exe` + rác (`Thumbs.db`, `~$*`) vào cách ly đúng đường dẫn tương đối | `apply extracts valid ZIPs, moves original ZIPs, executables, and system/Office lock junk to quarantine preserving relative paths` |
| **Không ghi đè khi trùng tên** (` (giai nen)`, ` (giai nen 2)`) | `apply appends (giai nen) and (giai nen 2) when target folder/file name already exists, never overwriting` |
| **Zip slip bị chặn** (`..`, đường dẫn tuyệt đối, `C:`) | `blocks zip-slip entries (../, absolute paths, drive letters) without writing outside target folder and logs warning` |
| **ZIP hỏng / có mật khẩu / ZIP lồng nhau** vào mục "Cần xem tay", không giải nén | `places corrupted ZIP, password-flagged ZIP, and nested ZIP-in-ZIP into Manual Review without extracting` |
| **Tên tiếng Việt không cờ UTF-8 (`cp1258`)** giải mã đúng ra NFC và ghi nhận đoán mã | `decodes non-UTF8-flagged cp1258 Vietnamese filenames inside ZIP to valid NFC and records encoding guess in report` |
| **Bên trong ZIP có `.exe` / rác hệ thống** → bỏ qua các mục đó, vẫn giải nén mục sạch | `skips executable and ignored junk entries inside a ZIP while extracting clean entries` |
| **Báo cáo đầy đủ các vấn đề chỉ đọc** (trùng MD5, đường dẫn > 240 ký tự, `0 byte`, tên NFD, thư mục rỗng, `--no-hash`) | `reports MD5 duplicates, long paths (>240 chars), 0-byte files, NFD names, and empty folders; skips MD5 when --no-hash is set` |
| **Chạy `--apply` 2 lần liên tiếp** không làm gì thêm | `running --apply a second time on an already-cleaned root is a safe no-op` |
| **Ngắt giữa chừng (`.ctn-partial` dở dang)** rồi chạy lại vẫn đúng | `recovers cleanly from leftover .ctn-partial directory of an interrupted run and completes extraction` |
| **`--undo` đưa về đúng như trước** (so chụp cây thư mục + MD5 từng file) + không xóa thư mục giải nén nếu người dùng đã sửa/thêm file | `undo restores exact pre-apply directory tree and MD5 hashes, and refuses to delete modified extracted folders` |
| **Từ chối chạy khi `--quarantine` nằm bên trong `--root`** | `rejects execution immediately when quarantine or report-dir is inside root` |
| **Di chuyển khác ổ đĩa (`EXDEV`)** copy + kiểm tra kích thước trước khi xóa nguồn | `falls back to verified copy + size check + unlink when rename throws EXDEV` |
| **Hiệu năng**: 5.000 file nhỏ + 20 ZIP chạy `dry-run` < 60 giây | `completes dry-run on 5,000 small files + 20 ZIP archives in under 60 seconds` (ghi số đo thực tế vào `J-report.md`) |

---

## 6. Phần chủ dự án sẽ tự làm (sau khi nghiệm thu code)

Agent **tuyệt đối không** chạy trên dữ liệu thật. Sau khi code và test xong, chủ dự án thực hiện theo đúng thứ tự an toàn sau trên máy Windows:

1. **Sao lưu toàn bộ `D:\CTN` sang ổ cứng rời** trước khi thử nghiệm.
2. Tạo một bản copy nhỏ để diễn tập (ví dụ copy 1 thư mục có chứa `.zip` ra `D:\thu-don-kho`):
   ```powershell
   # 1. Chạy thử (không sửa file nào)
   npm run prepare-library -- --root "D:\thu-don-kho" --quarantine "D:\thu-don-kho-cach-ly"

   # 2. Mở đọc báo cáo bao-cao.md và chi-tiet.csv trong D:\thu-don-kho-cach-ly\<thời-điểm>\

   # 3. Chạy làm thật trên bản thử
   npm run prepare-library -- --root "D:\thu-don-kho" --quarantine "D:\thu-don-kho-cach-ly" --apply

   # 4. Thử hoàn tác để kiểm tra thư mục trở về y hệt ban đầu
   npm run prepare-library -- --undo "D:\thu-don-kho-cach-ly\<thời-điểm>\nhat-ky.jsonl"
   ```
3. Khi đã yên tâm 100%, chạy thử (`dry-run`) trên `D:\CTN`, đọc kỹ `bao-cao.md`, rồi mới chạy `--apply` (bước `S3-1`).
