TRẠNG THÁI: DUYỆT

# PM review – Plan Brief G (03/12/2026)

Plan tốt: hiểu đúng bài toán, đủ tiêu chí nghiệm thu, các phương án mặc định hợp lý (tiêu đề cột 3 tab, khóa Cấu hình,
danh sách đuôi file, quy tắc isIgnoredFile). Bước 1 (git init, commit tài liệu, nhánh feat/s2-1-setup) đã đúng.
Được code, kèm các điểm bắt buộc sau:

## Điểm bắt buộc

1. **Prettier không được đụng tài liệu của PM.** Thêm `docs/`, `.agents/`, `AGENTS.md` vào `.prettierignore`
   để `format:check` không báo lỗi và `prettier --write` không định dạng lại file của PM.

2. **Tìm kiếm phải tính trước chỉ mục (chuẩn bị cho Brief I: 20.000 dòng, mỗi lần gõ < 100 ms).**
   Không normalize lại cả 4 trường của mọi bản ghi ở mỗi lần gõ. Thiết kế `search.ts`:
   - `toSearchText(record): string` – normalize một lần các trường, nối bằng khoảng trắng.
   - `parseQuery(query): string[]` – normalize và tách từ.
   - `matchesTokens(searchText, tokens): boolean` – mọi token là tiền tố của một từ trong searchText.
   - Giữ `matchesQuery(record, query)` làm hàm tiện ích gọi hai hàm trên.
   Thêm một test đo: 20.000 bản ghi giả, tính trước searchText, 1 lần lọc với query 2 từ phải < 100 ms
   (ghi số đo thực tế vào report; nếu máy CI chậm thì đặt ngưỡng test lỏng hơn nhưng vẫn ghi số).

3. **`setupSheet()` chạy lại khi tab đã tồn tại nhưng tiêu đề khác** (ví dụ người dùng đổi tên cột, hoặc phiên bản sau
   thêm cột): không ghi đè dòng 1 và không dời dữ liệu. Chỉ thêm các tiêu đề còn thiếu vào **cuối** dòng 1 và
   `console.warn` danh sách khác biệt. Có test cho logic so sánh tiêu đề (hàm thuần trong `schema.ts`).

4. **`ALERT_EMAIL` để trống thì dùng email chủ sở hữu script** (`Session.getEffectiveUser().getEmail()`); ghi rõ trong
   cột Ghi chú của tab Cấu hình.

5. **`gas:push` báo lỗi dễ hiểu** nếu chưa có `.clasp.json` (in hướng dẫn chạy `clasp create` theo README),
   thay vì lỗi khó hiểu của clasp.

## Ghi chú (không bắt buộc)

- Regex bỏ tiền tố số `/^\d{1,3}[.)\-_\s]+(.+)$/` đúng với các ca trong đặc tả, kể cả không bỏ `2026`. Giữ nguyên.
- Bảo vệ tab `Danh mục`: người được gõ "Tag thêm" phải có quyền **Người chỉnh sửa** trên Sheet. Ghi vào README
  (mục chia sẻ quyền): thành viên chỉ xem → Người xem; người gán tag → Người chỉnh sửa (vẫn chỉ sửa được cột Tag thêm).

---

# Nghiệm thu Brief G (03/12/2026)

TRẠNG THÁI: ĐẠT (phần code). Phần thử trên Google Sheet thật do chủ dự án làm theo report mục 3.

PM đã kiểm tra lại trên bản commit `feat/s2-1-setup`, cài sạch ở máy khác:
- `npm ci` thành công với **npm 10.9** (report mới thử npm 11) → đạt cả hai.
- `npm run check` qua, **70/70 test**; `npm run gas:build` ra đủ `Code.js` (có `function onOpen/setupSheet/doGet`
  ở cấp toàn cục), `index.html`, `appsscript.json` đúng 6 scope.
- Đủ 5 điểm bắt buộc của review. Cách so khớp tiền tố trong `matchesTokens` đúng và nhanh (5,7 ms / 20.000 dòng).
- Mẫu bảo vệ `addEditor(me)` rồi `removeEditors(...)` đúng mẫu chính thức của Google.

## Lưu ý chuyển sang Brief H (bắt buộc ở H)

Vùng mở khóa cột "Tag thêm" hiện cố định từ dòng 2 đến **số dòng hiện có** của tab. Khi đồng bộ thêm dòng mới vượt quá
số dòng đó, ô "Tag thêm" của dòng mới sẽ bị khóa. Brief H phải **áp lại vùng mở khóa sau mỗi lần ghi Danh mục**
(hàm dùng chung với setupSheet), có test cho hàm tính vùng.
