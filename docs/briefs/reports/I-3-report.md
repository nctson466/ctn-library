# Báo cáo I-3 – Sửa lỗi HtmlService xóa `//` làm hỏng JavaScript trên Web App

Nhánh làm việc: `feat/s2-3-web` (chưa merge vào `main`).

## 1. Đã làm gì

- **Loại bỏ hoàn toàn chuỗi `//` khỏi mã client (JS & CSS) nhúng trong `dist/index.html`**:
  - Trong `apps-script/src/web/search-engine.ts`: dựng `DRIVE_ORIGIN = ['https:', '', 'drive.google.com'].join('/')` (tránh bị esbuild gộp thành `'https://'` và tránh bị `HtmlService` xóa từ `//` đến cuối dòng).
  - Trong `apps-script/build.mjs`: bật `minifySyntax: true`, `minifyWhitespace: true`, `legalComments: 'none'` cho bundle client để loại toàn bộ chú thích `//`, xóa chú thích CSS, và bổ sung kiểm tra bắt buộc `assertNoDoubleSlash` — nếu `<script>` hoặc `<style>` còn bất kỳ chuỗi `//` nào sẽ báo lỗi kèm vị trí dòng/cột và dừng build ngay.
- **Test chống tái phát & test chạy thực tế trên JSDOM (`apps-script/__tests__/build.test.ts`)**:
  - Thêm test mô phỏng `HtmlService` xóa `/\/\/.*$/gm` trên `<script>` và `<style>` của `dist/index.html`: xác nhận nội dung sau khi xóa **giống hệt** trước khi xóa và `new Function(strippedScript)` không lỗi cú pháp.
  - Cài `jsdom` + `@types/jsdom` (devDependencies) và thêm test chạy `dist/index.html` đã qua mô phỏng `HtmlService` trong `JSDOM` với `google.script.run` / `google.script.url` giả: xác nhận `getCatalog()` được gọi, khung loading ẩn đi, và thẻ kết quả `"01. Rung Chuông Chùa.mp3"` cùng link Drive hiển thị đúng.
- **Sửa `apps-script/deploy.mjs`**:
  - Dùng mô tả mặc định không chứa dấu cách (`deploy-YYYYMMDD-HHmm`), bọc `--description "..."` an toàn khi chạy `shell: true` trên Windows, in đầy đủ kết quả của cả `clasp push -f` và `clasp deploy`, thoát mã lỗi nếu thất bại, và trích xuất số phiên bản (`@N`) để in rõ `"Đã cập nhật phiên bản N"`.
- Commit `docs/briefs/prompts/I-3.md` trên nhánh `feat/s2-3-web`.

## 2. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| Mã client sau build không còn `//` ở bất kỳ đâu (JS & CSS), `build.mjs` báo lỗi nếu phát hiện `//` | Đạt | `assertNoDoubleSlash` trong `apps-script/build.mjs` + `npm run gas:build` qua |
| Test mô phỏng `HtmlService` xóa `/\/\/.*$/gm`: script giống hệt trước/sau và `new Function(script)` không lỗi | Đạt | `apps-script/__tests__/build.test.ts` (test #2) |
| Test `jsdom` tối giản trên `dist/index.html` đã mô phỏng `HtmlService`: gọi `getCatalog`, hiện thẻ kết quả | Đạt | `apps-script/__tests__/build.test.ts` (test #3) |
| `apps-script/deploy.mjs` in rõ kết quả `clasp push` và `clasp deploy`, thoát lỗi khi thất bại, in `"Đã cập nhật phiên bản N"` | Đạt | Đã cập nhật `apps-script/deploy.mjs` |
| `npm run check` và `npm run gas:build` đạt; commit `I-3.md`; không merge `main` | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run` (**116/116 test** trên 13 file test) và `npm run gas:build` đều đạt |

## 3. Lệnh chủ dự án cần chạy

Mở PowerShell tại thư mục dự án (`d:\Dev\AI\ctn-library`) và chạy:

```powershell
npm run gas:deploy
```

Sau khi chạy xong, **dán toàn bộ kết quả in ra màn hình** vào chat cho PM kiểm tra (xác nhận có dòng `Đã cập nhật phiên bản N`), rồi mở lại link web:
https://script.google.com/macros/s/AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg/exec

## 4. Quyết định kỹ thuật và lý do

- Dùng `['https:', '', 'drive.google.com'].join('/')` thay vì `'https:' + '/' + '/drive.google.com'`: vì esbuild khi bật `minifySyntax: true` sẽ tự gộp phép nối chuỗi hằng (`+`) trở lại thành `'https://drive.google.com'`, trong khi `.join('/')` trên mảng không bị constant-fold và giữ nguyên không có `//` trong file `dist/index.html`.
- Dùng một chuỗi lệnh đầy đủ có dấu ngoặc kép quanh `--description "..."` trong `spawnSync(..., { shell: true })` của `deploy.mjs` để tránh lỗi Windows cắt đôi chuỗi mô tả có dấu cách thành nhiều tham số riêng lẻ.

## 5. Rủi ro hoặc việc còn dở

- Chờ chủ dự án chạy `npm run gas:deploy` và kiểm chứng trên link web thật trước khi PM merge `feat/s2-3-web` vào `main`.
