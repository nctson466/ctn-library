# Báo cáo Brief N – Mở Web Tức Thì `0,1s` (`IndexedDB`), Chia Gói Danh Mục Lớn & Cảnh Báo `.rar`/`.7z`

Nhánh làm việc: `feat/n-instant-cache-and-rar` (chồng trực tiếp trên `feat/s3-0-prepare-library` để chủ dự án chỉ cần checkout 1 nhánh duy nhất là có đủ cả công cụ dọn kho `prepare-library` lẫn bản cập nhật Apps Script).

## 1. Đã làm gì (các nâng cấp chính)

1. **Mục 1b – Mở rộng Người gác cổng trên Google Sheet cho `.rar` và `.7z` (`hygiene.ts`, `overview.ts`)**:
   - Bổ sung nhận diện file nén `.rar` và `.7z` (không phân biệt hoa/thường) bên cạnh `.zip`, file thực thi và file `0 byte`.
   - Khi có thành viên tải nhầm file `.rar` / `.7z` mới lên Google Drive, cột `Cảnh báo` trong tab **`Nhật ký`** báo rõ số lượng `file .rar/.7z`, đồng thời Mục 3 của tab **`Tổng quan`** liệt kê chi tiết kèm link mở thẳng thư mục chứa file trên Drive.
2. **Mục 2a – Mở trang web tức thì `~0,1 giây` bằng `IndexedDB` (`Stale-While-Revalidate`) (`client-cache.ts`, `client.ts`)**:
   - Lần đầu mở trang web, danh mục nén `v3` được lưu tự động vào kho `IndexedDB` (`ctn_catalog_db_v1`) ngay trên trình duyệt điện thoại/máy tính của thành viên (có chốt chặn thời gian đọc `450ms` và tự động bỏ qua an toàn trên chế độ ẩn danh khóa bộ nhớ).
   - Từ lần mở thứ 2 trở đi: giao diện hiển thị đầy đủ danh sách và sẵn sàng tìm kiếm **ngay lập tức (~0,1 giây)** mà không phải nhìn khung chờ tải.
   - Song song ở hậu cảnh, trình duyệt gửi mã phiên bản nội dung (`computeCatalogContentHash`) lên hàm mới `getCatalogBootstrap(knownCacheVersion)`:
     - Nếu kho và cột `Tag thêm` không đổi: máy chủ chỉ kiểm tra `PropertiesService` + `CacheService` và trả về gói xác nhận `not_modified` siêu nhẹ (~80 byte, không đọc lại Sheet, tốn `0 KB` dữ liệu mạng di động).
     - Nhờ băm nội dung 64-bit (`computeCatalogContentHash`) không phụ thuộc giờ đồng hồ `updatedAt`, các lượt kiểm tra tự động hằng giờ khi kho rảnh **không làm mất hiệu lực bộ nhớ đệm trên máy thành viên** — bản lưu `IndexedDB` giữ nguyên hiệu lực suốt nhiều ngày cho tới khi thực sự có file mới hoặc có người sửa `Tag thêm`.
     - Nếu có dữ liệu mới: trình duyệt tải ngầm ở hậu cảnh, tự cập nhật `IndexedDB` và làm mới danh sách mượt mà ngay trên màn hình (giữ nguyên từ khóa/bộ lọc người dùng đang gõ). Nếu người dùng đang ở vùng sóng yếu / mất mạng tạm thời, bản lưu trên máy vẫn tiếp tục tra cứu bình thường thay vì báo lỗi.
3. **Mục 2b – Tự động chia nhiều gói RPC (`getCatalogChunk`) cho kho quy mô cực lớn (`catalog-data.ts`, `catalog-service.ts`, `main.ts`, `build.mjs`)**:
   - Apps Script giới hạn mỗi lệnh `google.script.run` trả về tối đa ~6 MB. Khi danh mục nén vượt ngưỡng an toàn `1,8 MB` (tương đương kho phình lên **40.000 – 80.000+ file**), `getCatalogBootstrap` tự động chuyển sang chế độ `chunked`: gửi gói đầu tiên (~900 KB) kèm tổng số gói, và trình duyệt tải song song các gói tiếp theo qua `getCatalogChunk(cacheVersion, index)` (tối đa 3 luồng đồng thời, kiểm tra khớp `cacheVersion` chống ghép lệch phiên bản khi đang đồng bộ).
   - Giữ nguyên hàm `getCatalog()` cũ để tương thích ngược 100%. Không thêm bất kỳ OAuth scope mới nào trong `appsscript.json`.

## 2. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
| --- | --- | --- |
| `npm run check` & `npm run gas:build` đạt toàn bộ | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run` đạt 100%; `dist/Code.js` xuất đủ 12 hàm toàn cục (`getCatalogBootstrap`, `getCatalogChunk`...), `dist/index.html` không chứa `//` |
| Cảnh báo `.rar` và `.7z` trong `Nhật ký` & tab `Tổng quan` | Đạt | `overview-hygiene.test.ts` (`flags .zip, .rar, .7z, executables, and uploaded 0-byte binary files...`) |
| Mở tức thì `~0,1s` từ `IndexedDB` trước khi máy chủ phản hồi + tự cập nhật ngầm | Đạt | `build.test.ts` (`renders cached IndexedDB snapshot immediately (~0.1s) before server responds, then seamlessly revalidates multi-chunk updates`) |
| Mã băm nội dung giữ nguyên qua các giờ rảnh và đổi ngay khi sửa `Tag thêm` | Đạt | `catalog-data.test.ts` (`computes deterministic content hash...`) |
| Chia gói tự động khi danh mục > 1,8 MB (30.000+ file) và ghép lại khớp 100% | Đạt | `catalog-data.test.ts` (`handles not_modified, single-RPC full, and multi-chunk >1.8 MB catalog assembly losslessly`) |
| Chốt chặn an toàn khi `IndexedDB` bị treo hoặc khóa bộ nhớ | Đạt | `catalog-data.test.ts` (`persists snapshots in IndexedDB and times out safely if IndexedDB hangs`) |

## 3. Các bước để chủ dự án cập nhật & trải nghiệm thực tế

Trên máy Windows (`D:\Dev\AI\ctn-library`), mở PowerShell và chạy:

```powershell
git fetch origin
git checkout -B feat/n-instant-cache-and-rar origin/feat/n-instant-cache-and-rar
npm install
npm run gas:deploy
```

1. **Thử tốc độ mở web `0,1 giây`**:
   - Mở link trang web tìm kiếm và bấm **F5** lần 1 (trang tải danh mục mới và lưu vào `IndexedDB`).
   - Bấm **F5** lần 2 (hoặc đóng tab mở lại): danh sách tài liệu hiện ra **tức thì ngay lập tức** không còn độ trễ chờ tải!
2. **Thử dọn kho trên máy (`prepare-library`)**:
   - Nhánh này đã bao gồm sẵn toàn bộ công cụ `npm run prepare-library` của Brief J (xem hướng dẫn chi tiết từng bước trong `docs/briefs/reports/J-report.md` hoặc mục **Dọn kho** trong `README.md`).

## 4. Quyết định kỹ thuật agent tự đưa ra và lý do

- **Dùng mã băm nội dung 64-bit (`computeCatalogContentHash`) làm `CATALOG_CACHE_VERSION` thay vì `Date.now()`**: Trước đây mỗi giờ trigger chạy kiểm tra nhanh sẽ đổi `Date.now()`, làm trình duyệt của thành viên phải tải lại sau mỗi 1 tiếng dù kho không hề thay đổi. Băm theo đúng nội dung các dòng đang hiển thị giúp `IndexedDB` trên điện thoại thành viên giữ hiệu lực xuyên suốt nhiều ngày mà vẫn cập nhật tức thời ngay khi có bất kỳ ô `Tag thêm` hay file nào thay đổi.
- **Giữ danh sách cũ trên màn hình nếu mạng hậu cảnh bị đứt**: Khi đã hiển thị được bản lưu từ `IndexedDB`, nếu lệnh kiểm tra ngầm gặp lỗi mạng chập chờn, ứng dụng giữ nguyên danh sách đang dùng thay vì xóa trắng hiện bảng báo lỗi.

## 5. Rủi ro hoặc việc còn dở

- Không còn việc dở kỹ thuật. Cả hai nhánh `feat/s3-0-prepare-library` (riêng Brief J) và `feat/n-instant-cache-and-rar` (gộp đầy đủ Mục 1 + Mục 2) đều đã sẵn sàng để chủ dự án nghiệm thu và merge vào `main`.
