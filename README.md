# Kho tài nguyên CTN

Kho tài nguyên nội bộ cho đạo tràng Phật giáo CTN, xây dựng trên **Google Drive + Google Sheet + Google Apps Script**.

- **Google Drive** (`CTN-Library`): lưu trữ toàn bộ file gốc (ảnh, nhạc, video, PDF kinh, slide, sheet nhạc).
- **Google Sheet ("CTN – Danh mục")**: danh mục file tự động đồng bộ từ Drive, kèm cột **Tag thêm** để thành viên gán tag bổ sung.
- **Apps Script Web App**: giao diện tìm kiếm nhanh (gõ không dấu, gõ dở); bấm vào kết quả sẽ mở trực tiếp trình xem của Google Drive.

---

## Yêu cầu môi trường (trên máy chủ dự án)

- Node.js phiên bản **22 trở lên** (khuyến nghị Node 24, xem `.node-version`).
- Tài khoản Google chủ dự án (nơi giữ thư mục `CTN-Library`).

---

## Cài đặt lần đầu cho chủ dự án

### Bước 1: Cài thư viện dự án

Mở terminal tại thư mục repo và chạy:

```powershell
npm ci
```

### Bước 2: Bật Google Apps Script API

1. Mở trình duyệt và truy cập: https://script.google.com/home/usersettings
2. Bật tùy chọn **Google Apps Script API**.

### Bước 3: Cài đặt và đăng nhập `clasp`

```powershell
npm i -g @google/clasp
clasp login
```

Trình duyệt sẽ mở trang đăng nhập Google — chọn đúng tài khoản chủ dự án và bấm **Cho phép**.

### Bước 4: Tạo Google Sheet và dự án Apps Script gắn kèm

Chạy lệnh sau tại thư mục gốc của repo:

```powershell
clasp create --type sheets --title "CTN – Danh mục" --rootDir apps-script/dist
```

Sau khi chạy xong, kiểm tra file `.clasp.json` ở thư mục gốc dự án có đủ `scriptId` và `"rootDir": "apps-script/dist"` (xem mẫu trong `.clasp.json.example`).
_(Lưu ý: `.clasp.json` đã nằm trong `.gitignore`, không bao giờ commit file này lên Git.)_

### Bước 5: Build và đẩy code lên Apps Script

```powershell
npm run gas:push
```

### Bước 6: Khởi tạo 5 tab trên Google Sheet

1. Mở Google Sheet **"CTN – Danh mục"** vừa tạo (có thể mở từ Google Drive hoặc chạy `clasp open-script` rồi mở Sheet gắn kèm).
2. Tải lại trang Google Sheet (F5) để hiện menu **CTN** trên thanh công cụ.
3. Chọn **CTN → Tạo cấu trúc Sheet**.
4. Lần đầu chạy, Google sẽ hỏi cấp quyền — chọn tài khoản chủ dự án → **Nâng cao** → **Đi tới dự án** → **Cho phép**.
5. Kiểm tra Sheet đã có đủ 5 tab: `Tổng quan`, `Danh mục`, `Trùng lặp`, `Nhật ký`, `Cấu hình` (dòng 1 in đậm và cố định).
6. Có thể chạy lại **CTN → Tạo cấu trúc Sheet** hoặc **CTN → Làm mới Tổng quan & Rà soát Tag** bất kỳ lúc nào mà không làm mất dữ liệu đã có.

---

## Chia sẻ quyền trên Google Drive & Google Sheet

- **Thư mục `CTN-Library` trên Drive**:
  - Thành viên chỉ xem/tải: chia sẻ quyền **Người xem** (theo từng email hoặc Google Group, không bật chia sẻ công khai theo link).
  - Người đóng góp file: chia sẻ quyền **Người chỉnh sửa** để kéo thả file trực tiếp vào Drive.
- **Google Sheet "CTN – Danh mục"**:
  - Thành viên chỉ xem: chia sẻ quyền **Người xem**.
  - Người được phép gán **Tag thêm**: chia sẻ quyền **Người chỉnh sửa** trên Sheet. Nhờ cơ chế bảo vệ cột của `Tạo cấu trúc Sheet`, họ vẫn **chỉ sửa được duy nhất cột `Tag thêm`** trên tab `Danh mục`, không sửa được các cột khác hay các tab khác.

---

## Lệnh phát triển & deploy

| Lệnh                      | Tác dụng                                                                           |
| ------------------------- | ---------------------------------------------------------------------------------- |
| `npm run check`           | Chạy `typecheck` + `lint` + `format:check` + `test`                                |
| `npm run gas:build`       | Build TypeScript thành `apps-script/dist/Code.js`, `index.html`, `appsscript.json` |
| `npm run gas:push`        | Build và đẩy code lên Apps Script (`clasp push -f`)                                |
| `npm run gas:deploy`      | Build, đẩy code và cập nhật Web App giữ nguyên link (`apps-script/deploy.mjs`)     |
| `npm run prepare-library` | Công cụ dọn kho trên máy trước khi đồng bộ lên Google Drive                        |

> **Deploy Web App & cập nhật giữ nguyên link web:**
>
> - `DEPLOYMENT_ID`: `AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg`
> - **Link web**: https://script.google.com/macros/s/AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg/exec
>
> - **Cập nhật nhanh (tự build, push và deploy giữ nguyên link)**:
>
>   ```powershell
>   npm run gas:deploy
>   ```
>
>   Hoặc chạy thủ công:
>
>   ```powershell
>   npm run gas:push
>   clasp deploy --deploymentId AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg --description "vN"
>   ```
>
>   _(Luôn truyền `--deploymentId`; nếu chạy `clasp deploy` không có cờ này, Google sẽ tạo một đường link mới.)_

---

## Dọn kho trên máy trước khi đẩy lên Google Drive

Trước khi dùng Google Drive for desktop đồng bộ kho `D:\CTN` (~200 GB) lên thư mục `CTN-Library`, hãy dùng công cụ `prepare-library` để **tự động giải nén `.zip`** (hỗ trợ giải mã tên tiếng Việt `cp1258`), **chuyển file thực thi (`.exe`…) và rác hệ thống sang thư mục cách ly** (không bao giờ xóa file gốc), và **lập báo cáo** file trùng / file nén `.rar`/`.7z` cần xem tay.

### Bước 1: Sao lưu an toàn trước khi dọn

1. **Bắt buộc sao lưu toàn bộ `D:\CTN` sang ổ cứng rời** trước khi làm thật.
2. Tạo một thư mục cách ly nằm **bên ngoài** `D:\CTN` (ví dụ `D:\CTN-cach-ly` — tuyệt đối không đặt bên trong `D:\CTN`).
3. Nên copy thử 1 thư mục nhỏ có chứa `.zip` ra `D:\thu-don-kho` để diễn tập trước.

### Bước 2: Chạy thử (`dry-run` – mặc định, không sửa bất kỳ file nào)

```powershell
npm run prepare-library -- --root "D:\CTN" --quarantine "D:\CTN-cach-ly"
```

_(Nếu muốn chạy thử thật nhanh bỏ qua bước băm MD5 tìm trùng, thêm cờ `--no-hash`)._

### Bước 3: Đọc báo cáo kiểm tra

Mở thư mục báo cáo vừa in trên màn hình (`D:\CTN-cach-ly\<thời-điểm>\`):

- **`bao-cao.md`**: Tóm tắt tiếng Việt dễ đọc gồm số lượng từng loại file, danh sách ZIP sẽ giải nén, danh sách ZIP phải đoán bảng mã tiếng Việt (cần kiểm tra tên sau giải mã bằng mắt), các file `.rar`/`.7z` hoặc ZIP đặt mật khẩu nằm ở mục **Cần xem tay**, và các nhóm file trùng.
- **`chi-tiet.csv`**: Mở trực tiếp bằng Microsoft Excel (đã gắn sẵn mã UTF-8 BOM nên hiển thị đúng tiếng Việt).

### Bước 4: Làm thật (`--apply`)

Khi đã xem báo cáo và yên tâm, chạy lại lệnh kèm cờ `--apply`:

```powershell
npm run prepare-library -- --root "D:\CTN" --quarantine "D:\CTN-cach-ly" --apply
```

- Mỗi file `.zip` được giải nén vào thư mục tạm `.ctn-partial`, kiểm tra khớp mã CRC32 từng file xong mới đổi sang tên thật rồi chuyển `.zip` gốc sang `D:\CTN-cach-ly\<thời-điểm>\files\`.
- Nếu lỡ tắt máy giữa chừng, cứ chạy lại đúng lệnh trên — công cụ sẽ tự dọn phần `.ctn-partial` dở dang và làm tiếp an toàn.

### Bước 5: Hoàn tác (`--undo` – nếu muốn quay lại như trước khi chạy)

Mỗi lần chạy `--apply` đều lưu lại sổ nhật ký `nhat-ky.jsonl`. Để đưa toàn bộ file cách ly về chỗ cũ và dọn các thư mục vừa giải nén (chỉ xóa khi nội dung chưa bị bạn chỉnh sửa):

```powershell
npm run prepare-library -- --undo "D:\CTN-cach-ly\2026-12-05_1030\nhat-ky.jsonl"
```
