# Báo cáo Brief M – Nâng cấp hệ thống Đồng bộ, Quản trị Sheet & Tối ưu tải Web

Nhánh làm việc: `feat/m-system-upgrades` (từ `main` sau khi đã merge Brief L).

## 1. Đã làm gì (danh sách commit)

- `441fa5e` `feat(sync): add Drive.Changes fast check, Tag thêm inheritance, and parentFolderId tracking`:
  - **Kiểm tra nhanh biến động bằng `Drive.Changes` (`drive-client.ts`, `state.ts`)**: Khi chạy theo lịch tự động hằng giờ (`syncLibrary(e)` có `triggerUid`), kiểm tra `Drive.Changes.list` chỉ bằng 1 lệnh API (~1,5 giây). Nếu không có thay đổi nào trên Drive (và lần quét đầy đủ gần nhất chưa quá 24 giờ), bỏ qua duyệt cây thư mục, chỉ làm mới cache web để cập nhật `Tag thêm` mới gõ — bảo vệ tuyệt đối hạn ngạch 90 phút trigger/ngày của tài khoản Gmail cá nhân. Bấm menu **"CTN → Đồng bộ ngay"** thủ công vẫn luôn quét đối soát đầy đủ 100%.
  - **Kế thừa `Tag thêm` khi thay file mới (`merge.ts`)**: Khi thành viên xóa bản cũ trên Drive rồi tải bản sửa lỗi mới có cùng `Thư mục + Tên` (hỗ trợ cả NFC/NFD, không phân biệt hoa/thường), dòng mới thêm vào cuối `Danh mục` tự động kế thừa `Tag thêm` của dòng cũ vừa mất và ghi chú số lượng vào `Nhật ký`. Tuyệt đối không bao giờ ghi đè cột `Tag thêm` của các dòng đang tồn tại.
  - **Lưu `parentFolderId` khi quét (`scanner.ts`, `scan-sheet.ts`)**: Phục vụ tạo đường link mở thẳng thư mục chứa file trên Google Drive.
- `633d374` `feat(sheet,web): add Overview dashboard, Tag audit, upgraded Duplicates, hygiene alerts, and v3 payload compression`:
  - **Bỏ qua ghi đè 200.000+ ô trên Sheet khi kho không đổi (`runner.ts`, `isCatalogUnchanged`)**: Nếu lượt quét không có file thêm/sửa/xóa/khôi phục, giữ nguyên `Danh mục` và `Trùng lặp` (không làm phình lịch sử phiên bản Sheet và không gây khựng cho người đang gõ `Tag thêm`).
  - **Nén từ điển JSON `CatalogPayload v3` (`catalog-data.ts`, `client.ts`)**: Tách bảng từ điển `folders[]` và `autoTags[]`, thay chuỗi lặp lại trên hàng chục nghìn dòng bằng chỉ số nguyên — giảm **> 60%–70% dung lượng truyền tải** trên mạng di động mà vẫn tương thích ngược với payload `v1`/`v2`.
  - **Giới hạn tab `Nhật ký` tối đa 1.000 dòng (`MAX_LOG_ROWS`, `computeLogRowsToDelete`)**: Tự động cắt dòng nhật ký cũ nhất khi vượt 1.000 dòng dữ liệu.
  - **Nâng cấp tab `Trùng lặp` (`duplicates.ts`, `schema.ts`)**: Mở rộng lên 11 cột với `Mã nhóm` (`#1`, `#2`...), tô nền xen kẽ trắng / ngà theo từng nhóm trùng, cột `Gợi ý kiểm tra` (nhận diện bản nằm trong thư mục `Cũ` / `New folder` hoặc tên có hậu tố `(1)`, `Copy`), và cột `Link thư mục` mở thẳng thư mục Drive chứa file.
  - **Người gác cổng phát hiện file lạ (`hygiene.ts`)**: Cảnh báo ngay trong cột `Cảnh báo` của `Nhật ký` khi có thành viên vừa tải nhầm file `.zip` (chưa giải nén), file thực thi (`.exe`, `.bat`, `.msi`...) hoặc file rỗng `0 byte` lên kho (không báo nhầm Google Docs/Sheets/Slides).
  - **Tab `Tổng quan` & Công cụ rà soát `Tag thêm` (`overview.ts`, `main.ts`)**: Bảng điều khiển tự động cập nhật sau mỗi lần đồng bộ (hoặc qua menu **"CTN → Làm mới Tổng quan & Rà soát Tag"**) gồm 4 phần: Tình trạng chung, Phân bổ dung lượng theo 6 loại file, Danh sách file cần lưu ý (`.zip`/thực thi/`0 byte`), và Rà soát các nhóm `Tag thêm` viết lệch dấu / hoa thường (chỉ đọc, không tự ý sửa `Tag thêm`).
- `f6d4b74` `test: add unit and integration tests for Brief M system upgrades`:
  - Thêm `overview-hygiene.test.ts` và mở rộng toàn bộ bộ test (`126` test trên `14` file test).

## 2. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
| --- | --- | --- |
| `npm run check` & `npm run gas:build` đạt toàn bộ | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run`: **126/126 test đạt**; `dist/Code.js` xuất đủ 10 hàm toàn cục, `dist/index.html` không chứa `//` |
| Kiểm tra nhanh `Drive.Changes` chỉ áp dụng cho trigger tự động khi rảnh < 24h | Đạt | `state.test.ts` (`canAttemptIncrementalCheck & shouldSkipFullScan`) |
| Bỏ ghi đè Sheet khi kho không đổi + giới hạn `Nhật ký` 1.000 dòng | Đạt | `merge.test.ts` (`isCatalogUnchanged`) + `schema.test.ts` (`computeLogRowsToDelete`) |
| Kế thừa `Tag thêm` khi xóa file cũ và tải lại bản mới cùng thư mục + tên | Đạt | `merge.test.ts` (kiểm chứng cả NFC/NFD, chữ hoa/thường và không lây nhầm sang file mới khác tên) |
| Nén từ điển JSON `v3` giảm > 60% dung lượng và giải mã khớp 100% | Đạt | `catalog-data.test.ts` (5.000 file thực tế trên 50 thư mục) + `build.test.ts` (`jsdom` chạy với payload `v: 3`) |
| Tab `Trùng lặp` có mã nhóm, màu nền xen kẽ, gợi ý bản sao, link thư mục | Đạt | `duplicates.test.ts` |
| Cảnh báo `.zip` / `.exe` / `0 byte` & Tab `Tổng quan` + Rà soát `Tag thêm` | Đạt | `overview-hygiene.test.ts` (`3/3` test suite) |
| Không thêm bất kỳ OAuth scope mới nào | Đạt | `appsscript.json` giữ nguyên 6 scope cũ (`Drive.Changes` dùng chung `drive.readonly`), chủ dự án **không phải cấp quyền lại** |

## 3. Các bước để chủ dự án tự thử trên Google Sheet & Web

1. Trên máy tính của bạn (`D:\Dev\AI\ctn-library`), chạy cụm lệnh sau trong PowerShell:
   ```powershell
   git fetch origin
   git checkout feat/m-system-upgrades
   npm run gas:deploy
   ```
2. Mở Google Sheet **"CTN – Danh mục"**, nhấn **F5** để tải lại menu **CTN**:
   - Bấm **CTN → Tạo cấu trúc Sheet** (hoặc **CTN → Đồng bộ ngay**): tab **`Tổng quan`** sẽ xuất hiện ở đầu bảng với thống kê đầy đủ 4 phần (số lượng, dung lượng từng loại, file cần lưu ý, và rà soát `Tag thêm` lệch dấu).
   - Mở tab **`Trùng lặp`** (sau khi chạy `Đồng bộ ngay`): thấy cột `Mã nhóm` (`#1`, `#2`...), màu nền xen kẽ theo nhóm, cột `Gợi ý kiểm tra` và `Link thư mục`.
   - Thử chạy **CTN → Đồng bộ ngay** lần thứ 2 liên tiếp: mở tab **`Nhật ký`** sẽ thấy ghi chú `"Không đổi trên Drive (bỏ qua ghi đè Sheet)"` chạy cực nhanh.
3. Mở lại trang web tìm kiếm và bấm **F5**: kiểm tra danh sách tải nhanh và đầy đủ dữ liệu từ định dạng nén `v3`.

## 4. Quyết định kỹ thuật agent tự đưa ra và lý do

- **Chỉ kế thừa `Tag thêm` khi trùng khít `Thư mục + Tên`, không kế thừa theo `MD5` đơn thuần**: Tránh rủi ro hai file mẫu khác mục đích ở hai thư mục khác nhau tình cờ có nội dung giống nhau làm lây nhầm `Tag thêm`.
- **Chụp `startPageToken` của `Drive.Changes` ngay *trước* khi bắt đầu quét BFS**: Đảm bảo nếu có ai tải file mới lên Drive đúng vào lúc lượt quét đang chạy dở (5 phút), lượt kiểm tra nhanh kế tiếp vẫn phát hiện được thay đổi đó mà không bỏ sót.
- **Không đổi `appsscript.json`**: Mọi API mới (`Drive.Changes.getStartPageToken`, `Drive.Changes.list`) đều nằm gọn trong quyền `drive.readonly` đã cấp từ đầu nên chủ dự án không bị hỏi cấp quyền lại khi deploy.

## 5. Việc tiếp theo sau khi nghiệm thu Brief M

- Sau khi bạn thử nghiệm và đồng ý merge `feat/m-system-upgrades` vào `main`, việc lớn cuối cùng trước khi đẩy kho thật 200 GB lên Drive là **Brief J (`tools/prepare-library/`)** – công cụ dọn kho trên máy Windows (`D:\CTN`: giải nén `.zip` tiếng Việt, cách ly `.exe`/rác hệ thống, xuất báo cáo và hỗ trợ `--undo`).
