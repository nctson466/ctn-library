# AGENTS.md – Kho tài nguyên CTN (quy tắc cho agent Antigravity)

File này là bối cảnh cố định cho agent lập trình. Đọc hết trước khi làm bất kỳ việc gì.
Kế hoạch đầy đủ (do PM giữ): https://claude.ai/artifact/1YUsUX8zYiHgpgeReWk5Vb

> **Làm lại từ đầu ngày 03/12/2026** trên **Google Drive + Google Sheet + Apps Script**. Hướng Cloudflare trước đây
> đã bỏ hẳn, không còn code cũ trong repo.

## 1. Dự án là gì

Kho tài nguyên nội bộ cho đạo tràng Phật giáo CTN: khoảng 200 GB ảnh, nhạc, video, PDF kinh, slide, sheet nhạc.
- **Google Drive** (tài khoản 5TB của chủ dự án) là nơi lưu file, thư mục gốc `CTN-Library`.
- **Google Sheet "CTN – Danh mục"** là danh mục: mỗi file một dòng, có tag tự sinh và tag do người dùng gán tay.
- **Apps Script gắn với Sheet** (container-bound) làm 2 việc: đồng bộ Drive → Sheet theo lịch, và phục vụ một
  **web tìm kiếm** (HtmlService). Bấm vào kết quả thì mở **trình xem của Google Drive** để nghe, xem, đọc, tải về.

Nguyên tắc số 1: **càng đơn giản càng tốt; cái gì Google đã làm sẵn thì không tự làm lại.** Chi phí: 0đ.

## 2. Quyết định đã chốt (KHÔNG tự ý thay đổi – muốn đổi phải hỏi)

| Chủ đề | Quyết định |
|---|---|
| Quyền xem | Chỉ thành viên có tài khoản Google: chủ dự án chia sẻ thư mục `CTN-Library` (Người xem) và Sheet (Người xem) cho từng email hoặc Google Group. Không chia sẻ công khai theo link |
| Web app | Deploy với `executeAs: USER_DEPLOYING`, `access: ANYONE` (bắt buộc đăng nhập Google). Web chỉ hiện danh mục; quyền mở file do Drive kiểm soát |
| Upload | Người đóng góp (được chia sẻ quyền Người chỉnh sửa trên `CTN-Library`) kéo thả thẳng vào Drive. **Không** làm chức năng upload trên web |
| Phát / xem | Không phát trên web. Mở `https://drive.google.com/file/d/<id>/view`; tải về bằng `https://drive.google.com/uc?export=download&id=<id>` |
| Phân loại | Tag phẳng. Cột "Tag tự động" do script sinh theo đường dẫn (quy tắc trong `docs/briefs/brief-d-test-cases.md`); cột "Tag thêm" do người dùng gõ tay, **script không bao giờ ghi đè cột này** |
| Xóa | Xóa trên Drive (vào thùng rác Drive). Lần đồng bộ sau đánh dấu dòng là "Đã xóa", không xóa dòng |
| Trùng | Theo `md5Checksum` + `size` của Drive, xuất ra tab "Trùng lặp" để chủ dự án tự xử lý |
| File bị bỏ qua | `isIgnoredFile` (desktop.ini, Thumbs.db, Folder.jpg, AlbumArtSmall.jpg, .DS_Store, *.ctn-partial). File Google Docs/Sheets/Slides gốc **được giữ**, kind = doc |

## 3. Kiến trúc code

```
apps-script/
  src/
    main.ts          Điểm vào: onOpen (menu "CTN"), doGet (web), các hàm trigger
    sync/            Đồng bộ Drive → Sheet (quét có checkpoint, gộp, an toàn xóa, trùng lặp)
    web/             index.html + client.ts (giao diện tìm kiếm chạy trên trình duyệt)
    sheet/           Đọc/ghi Sheet theo lô (getValues/setValues một lần)
  appsscript.json    Manifest: timeZone Asia/Ho_Chi_Minh, V8, Advanced Drive Service v3, webapp, oauthScopes tối thiểu
  build.mjs          esbuild: gom src/ + src/shared/ thành dist/Code.js và dist/index.html
  dist/              Kết quả build để `clasp push` (không sửa tay)
src/shared/          normalize, tagging, files – logic thuần dùng chung cho script và web, viết theo đặc tả
                     docs/briefs/brief-d-test-cases.md, không phụ thuộc runtime, có test đầy đủ
```

- Viết TypeScript, build bằng esbuild ra **một file `Code.js`** (Apps Script không hỗ trợ import). Logic thuần
  (gộp dữ liệu, an toàn xóa, tìm kiếm) tách khỏi API Google để test được bằng Vitest với dữ liệu giả.
- Gọi Drive bằng **Advanced Drive Service v3** (`Drive.Files.list`, `pageSize: 1000`, `fields` tối thiểu), không dùng
  `DriveApp` để duyệt kho lớn (chậm).
- Đọc/ghi Sheet **theo lô**: đọc toàn bộ một lần, xử lý trong bộ nhớ, ghi lại một lần. Không gọi `getRange` trong vòng lặp.
- Giới hạn Apps Script phải tính tới: mỗi lần chạy tối đa 6 phút (tự dừng ở ~4,5 phút, lưu tiến độ, hẹn trigger
  chạy tiếp); tổng thời gian trigger mỗi ngày có hạn với tài khoản gmail thường.
- Deploy bằng `clasp` (`clasp push`, `clasp deploy`). Chủ dự án tự chạy `clasp login`.

## 4. Cấu trúc Sheet "CTN – Danh mục"

| Tab | Nội dung |
|---|---|
| `Danh mục` | Drive ID · Tên · Loại · Thư mục · Tag tự động · **Tag thêm** · Kích thước (MB) · MD5 · Sửa lần cuối · Trạng thái (Đang có / Đã xóa) · Lần quét · Link |
| `Trùng lặp` | Nhóm file trùng md5 + size, sắp theo dung lượng dư giảm dần |
| `Nhật ký` | Mỗi lần đồng bộ: thời điểm, số file thêm / sửa / đánh dấu xóa, cảnh báo |
| `Cấu hình` | ID thư mục `CTN-Library`, ngưỡng an toàn xóa, email nhận cảnh báo |

Khóa của mỗi dòng là **Drive ID**. Người dùng chỉ được sửa cột **Tag thêm** (bảo vệ các cột khác bằng Protected range,
chỉ chủ dự án sửa được).

## 5. Quy ước

- Tên biến, hàm, commit viết tiếng Anh; chữ hiển thị viết tiếng Việt.
- Mỗi việc một nhánh `feat/<mã-việc>-<mô-tả-ngắn>`, commit nhỏ, merge vào `main` sau khi PM nghiệm thu.
- `npm run check` (typecheck + lint + test) phải qua trước khi báo xong. Test logic thuần, không cần gọi Google thật.
- Không thêm thư viện nếu vài dòng code làm được.

## 6. TUYỆT ĐỐI KHÔNG làm nếu brief chưa cho phép

- Xóa, di chuyển, đổi tên hay đổi quyền chia sẻ file trong `CTN-Library` (script chỉ **đọc** Drive).
- Chạy script trên D:\CTN thật, hoặc lệnh xóa file trên máy chủ dự án **ngoài thư mục repo**.
- Xóa thư mục repo, xóa `.git`, `git reset --hard`, `git clean`, force-push, hay xóa hàng loạt ngoài danh sách brief cho phép.
- Đọc, in, ghi file `.dev.vars`, `.clasprc.json` hay bất kỳ token nào.
- Ghi đè cột "Tag thêm"; xóa dòng trong tab `Danh mục`.
- Đổi kiến trúc ở mục 1–3; thêm dịch vụ tốn phí.

## 7. Mẫu báo cáo khi xong việc

1. Đã làm gì (danh sách commit)
2. Từng tiêu chí nghiệm thu: đạt / chưa đạt, kèm cách kiểm tra
3. Các bước để chủ dự án tự thử
4. Quyết định kỹ thuật agent tự đưa ra và lý do
5. Rủi ro hoặc việc còn dở

## 8. Quy trình và skill

- Quy trình nhận việc, lập plan, chờ PM review, báo cáo: `docs/WORKFLOW.md` và skill `ctn-workflow`.
- Kỹ thuật Apps Script (build, giới hạn nền tảng, Sheet, trigger, web, deploy): skill `ctn-apps-script`.
- Lệnh giao việc nằm ở `docs/briefs/prompts/`; plan và report ghi vào `docs/briefs/reports/`;
  nhận xét của PM nằm ở `docs/briefs/reviews/`.
