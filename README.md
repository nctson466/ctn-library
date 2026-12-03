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

### Bước 6: Khởi tạo 4 tab trên Google Sheet

1. Mở Google Sheet **"CTN – Danh mục"** vừa tạo (có thể mở từ Google Drive hoặc chạy `clasp open-script` rồi mở Sheet gắn kèm).
2. Tải lại trang Google Sheet (F5) để hiện menu **CTN** trên thanh công cụ.
3. Chọn **CTN → Tạo cấu trúc Sheet**.
4. Lần đầu chạy, Google sẽ hỏi cấp quyền — chọn tài khoản chủ dự án → **Nâng cao** → **Đi tới dự án** → **Cho phép**.
5. Kiểm tra Sheet đã có đủ 4 tab: `Danh mục`, `Trùng lặp`, `Nhật ký`, `Cấu hình` (dòng 1 in đậm và cố định).
6. Có thể chạy lại **CTN → Tạo cấu trúc Sheet** bất kỳ lúc nào mà không làm mất dữ liệu đã có.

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

| Lệnh                 | Tác dụng                                                                           |
| -------------------- | ---------------------------------------------------------------------------------- |
| `npm run check`      | Chạy `typecheck` + `lint` + `format:check` + `test`                                |
| `npm run gas:build`  | Build TypeScript thành `apps-script/dist/Code.js`, `index.html`, `appsscript.json` |
| `npm run gas:push`   | Build và đẩy code lên Apps Script (`clasp push -f`)                                |
| `npm run gas:deploy` | Build, đẩy code và deploy lần đầu (`clasp deploy`)                                 |

> **Deploy Web App lần đầu & cập nhật giữ nguyên link web:**
>
> - **Lần đầu tiên**:
>
>   ```powershell
>   npm run gas:push
>   clasp deploy --description "v1"
>   ```
>
>   Lệnh sẽ in ra một `deploymentId` (dạng `AKfycb...`, **không phải bí mật**). Ghi `deploymentId` vào dòng dưới đây để dùng cho các lần cập nhật sau, và mở link web (`https://script.google.com/macros/s/<DEPLOYMENT_ID>/exec`) một lần bằng tài khoản chủ dự án để cấp quyền nếu Google hỏi.
>
>   - `DEPLOYMENT_ID`: _(chủ dự án điền sau lần deploy đầu)_
>
> - **Các lần cập nhật sau (giữ nguyên đường link web)**:
>   ```powershell
>   npm run gas:push
>   clasp deploy --deploymentId <DEPLOYMENT_ID> --description "v2"
>   ```
>   _(Luôn truyền `--deploymentId`; nếu chạy `clasp deploy` không có cờ này, Google sẽ tạo một đường link mới.)_
