# Hướng dẫn Vận hành & Bàn giao cho Agent (Go-Live Kho CTN)

Tài liệu này dùng để chủ dự án **kéo code mới về máy Windows (`D:\Dev\AI\ctn-library`) rồi giao cho Agent xử lý tự động tối đa mọi bước kỹ thuật**, đồng thời ghi rõ 3 thao tác ngắn chủ dự án tự bấm trên trình duyệt (vì lý do bảo mật tài khoản Google).

> **Câu lệnh mẫu để chủ dự án copy gửi cho Agent trên máy Windows:**
> ```text
> Đọc AGENTS.md và docs/HUONG-DAN-VAN-HANH-VA-GIAO-AGENT.md rồi thực hiện lần lượt toàn bộ các bước thuộc phần Agent. Bước nào cần tôi tự bấm trên Google Drive/Sheet thì dừng lại hướng dẫn ngắn gọn từng cú bấm.
> ```

---

## 1. Bối cảnh hiện tại (đã hoàn thành)

- Toàn bộ code **Brief J (`prepare-library`)**, **Brief L (Giao diện Web gọn)**, **Brief M (Đồng bộ thông minh `Drive.Changes`, Tab `Tổng quan`, `Trùng lặp`, nén `v3`)** và **Brief N (Mở web tức thì `0,1s` bằng `IndexedDB`, chia gói danh mục lớn, cảnh báo `.rar`/`.7z`)** đã được kiểm thử **137/137 test** và gộp vào nhánh `main`.
- Kho thật `D:\CTN` (~200 GB) đã được dọn sạch thành công bằng `--apply`:
  - **6.325 file sạch**, **24/24 file ZIP** đã giải nén & kiểm tra CRC32, **0 file lỗi/cần xem tay**.
  - **341 file rác/thực thi/vỏ ZIP** đã cách ly an toàn sang `D:\CTN-cach-ly\2026-12-04_1933\` (báo cáo MD5 trùng 481 nhóm) và `D:\CTN-cach-ly\2026-12-04_2038\` (có sẵn `nhat-ky.jsonl` để `--undo` nếu cần).
- `DEPLOYMENT_ID` cố định của Web App:
  `AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg`

---

## 2. Quy tắc an toàn bắt buộc cho Agent

Khi thực thi tài liệu này trên máy Windows của chủ dự án, Agent **TUYỆT ĐỐI KHÔNG**:
1. Xóa, đổi tên, di chuyển file trong `D:\CTN`, `D:\CTN-cach-ly` hoặc thư mục Google Drive thật.
2. Đọc, in ra màn hình hoặc chỉnh sửa `.clasprc.json`, `.clasp.json`, `.dev.vars` hay bất kỳ token đăng nhập nào.
3. Chạy `clasp deploy` **thiếu `--deploymentId`** (sẽ làm đổi đường link Web App của đạo tràng). Luôn dùng `npm run gas:deploy`.
4. Chạy `git reset --hard`, `git clean -fd` hoặc force-push.

---

## 3. Phần việc Agent tự làm hoàn toàn trên máy Windows

### Bước A1 – Đồng bộ mã nguồn mới nhất & cài gói phụ thuộc
Chạy tại `D:\Dev\AI\ctn-library`:
```powershell
git checkout main
git pull origin main
npm install
npm run check
```
- **Kỳ vọng**: nhánh `main` sạch, `npm run check` qua 100% (`tsc`, `eslint`, `prettier`, `vitest`).

### Bước A2 – Build & Deploy bản Apps Script + Web App mới nhất (giữ nguyên link)
```powershell
npm run gas:deploy
```
- **Kỳ vọng**: lệnh chạy `apps-script/build.mjs` → `clasp push -f` → `clasp deploy --deploymentId AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg` thành công.
- Nếu `clasp` báo hết hạn phiên đăng nhập, **dừng lại** và hướng dẫn chủ dự án tự chạy `npx clasp login` trên trình duyệt rồi chạy lại `npm run gas:deploy`.

### Bước A3 – Hỗ trợ kiểm tra đối chiếu tiến độ tải `D:\CTN` lên Google Drive (chỉ đọc)
Khi chủ dự án báo đã bật **Google Drive for desktop** để tải `D:\CTN` lên `CTN-Library`, Agent có thể dùng lệnh chỉ đọc (PowerShell) để đối chiếu số lượng file giữa `D:\CTN` và thư mục đồng bộ trên ổ Google Drive (nếu có gắn ổ ảo, ví dụ `G:\My Drive\CTN-Library`):
```powershell
(Get-ChildItem -LiteralPath "D:\CTN" -File -Recurse).Count
# So sánh với thư mục CTN-Library trên ổ Google Drive (nếu có gắn ổ ảo)
```
- **Lưu ý**: Chỉ chạy lệnh đếm file **chỉ đọc**; không ghi/xóa bất kỳ file nào trong `D:\CTN` hay ổ Drive.

### Bước A4 – Hỗ trợ xử lý phản hồi sau khi nhóm dùng thử (S3-7)
Khi chủ dự án chuyển phản hồi hoặc ảnh chụp lỗi từ thành viên dùng thử:
- Tạo nhánh mới `fix/<mô-tả-ngắn>` từ `main`.
- Sửa code, viết test tương ứng, chạy `npm run gas:build && npm run check` đạt 100%.
- Chạy `npm run gas:deploy` để cập nhật ngay cho chủ dự án kiểm tra thực tế, rồi báo cáo ngắn gọn theo mục 7 của `AGENTS.md`.

---

## 4. Phần việc chủ dự án tự bấm trên Google Drive & Google Sheet (khoảng 5 phút)

*(Agent dừng lại và nhắc chủ dự án lần lượt 3 việc dưới đây sau khi hoàn tất Bước A1–A2):*

### Việc 1 – Tải `D:\CTN` lên thư mục `CTN-Library` trên Google Drive (`S3-2`)
1. Mở ứng dụng **Google Drive for desktop** trên máy Windows (đăng nhập bằng tài khoản Google 5 TB chủ dự án).
2. Tải toàn bộ thư mục con bên trong `D:\CTN` vào thư mục gốc **`CTN-Library`** trên Google Drive.
3. Để máy tải cho đến khi Google Drive for desktop báo **hoàn tất 100%** (6.325 file).
4. **Giữ lại `D:\CTN-cach-ly`** thêm vài ngày cho tới khi kiểm tra xong hết mới xóa.

### Việc 2 – Nối Google Sheet với `CTN-Library` thật & chạy đồng bộ (`S3-3`)
1. Mở thư mục **`CTN-Library`** trên Google Drive bằng trình duyệt, copy đoạn mã ID ở cuối thanh địa chỉ (sau chữ `/folders/`).
2. Mở Google Sheet **"CTN – Danh mục"**, nhấn **F5** để nạp menu mới nhất.
3. Vào tab **`Cấu hình`** → dán ID vừa copy vào ô giá trị của dòng **`ROOT_FOLDER_ID`**.
4. Trên thanh menu trên cùng, bấm **CTN → Đồng bộ ngay** (đợi khoảng 1–2 phút cho 6.325 file).
5. Mở tab **`Tổng quan`** kiểm tra:
   - Dòng **Tổng số file đang có** khớp xấp xỉ **6.325 file**.
   - Nếu trước đây chưa cài lịch tự động, bấm thêm **CTN → Cài lịch đồng bộ hằng giờ**.
6. *(Tùy chọn – `S3-4`)*: Mở tab **`Trùng lặp`** để xóa dần các bản file trùng nặng nhất trên Drive (nhấn vào cột **Link thư mục** mở thẳng chỗ chứa file).

### Việc 3 – Chia sẻ quyền & mời 5–10 thành viên dùng thử (`S3-5` & `S3-6`)
1. Trên Google Drive: bấm chuột phải vào thư mục **`CTN-Library`** → **Chia sẻ**:
   - Thêm email (hoặc Google Group) thành viên với quyền **Người xem**.
   - Thêm email người phụ trách cập nhật tài liệu với quyền **Người chỉnh sửa**.
   - *(Không bật "Bất kỳ ai có đường liên kết")*.
2. Trên Google Sheet **"CTN – Danh mục"** → **Chia sẻ**:
   - Thêm thành viên với quyền **Người xem** (hoặc **Người chỉnh sửa** cho người được phép gõ cột `Tag thêm` — các cột khác đã được khóa bảo vệ sẵn).
3. Mở **link Web tìm kiếm**, nhấn **F5** 2 lần (lần 2 sẽ mở tức thì ~0,1 giây), kiểm tra tìm thử 1 bài nhạc + 1 ảnh + 1 file PDF.
4. Gửi tin nhắn mẫu dưới đây vào nhóm Zalo dùng thử (5–10 người):

> **Mẫu tin nhắn gửi nhóm dùng thử:**
> ```text
> Kính gửi cả nhà link Kho tài nguyên CTN bản dùng thử:
> <DÁN LINK WEB APP VÀO ĐÂY>
>
> Cách dùng nhanh:
> 1. Mở link bằng tài khoản Gmail đã gửi đăng ký (nếu trình duyệt đăng nhập nhiều Gmail thì chọn đúng Gmail đó).
> 2. Gõ từ khóa không dấu đều tìm được (ví dụ: "rung chuong", "vu lan", "phat dan").
> 3. Bấm vào kết quả để nghe/xem/tải trực tiếp từ Google Drive; có thể bấm dấu lưu bên phải để gom nhiều bài gửi vào Zalo.
>
> Mọi người dùng thử trên cả điện thoại và máy tính, thấy chỗ nào khó dùng hoặc thiếu tài liệu thì nhắn lại để nhóm hoàn thiện thêm ạ!
> ```
