# Báo cáo I-2 – Sửa sau thử thật Brief I

Nhánh làm việc: `feat/s2-3-web` (chưa merge vào `main`).

## 1. Đã làm gì

- **Lỗi 1 (treo ở "Đang tải danh mục…" khi Chrome đăng nhập nhiều tài khoản Google)**:
  - Tạo module thuần `apps-script/src/web/async-guard.ts` với `callOnceWithTimeout` (giới hạn `getLocation` tối đa **1,5 giây**, bảo đảm `startWithHash` chỉ chạy **1 lần** dù callback đến muộn) và `callWithDeadline` (giới hạn `getCatalog` **25 giây**, báo lỗi khi quá hạn nhưng vẫn nhận kết quả về muộn để ẩn hộp lỗi và hiển thị bình thường).
  - Tích hợp vào `apps-script/src/web/client.ts` và bổ sung hướng dẫn mở cửa sổ ẩn danh / đăng xuất bớt tài khoản Google vào hộp lỗi trong `apps-script/src/web/index.html` & `styles.css`.
  - Thêm 6 unit test dùng `setTimeout` giả trong `apps-script/__tests__/async-guard.test.ts` (đến trước hạn, đến sau hạn, không bao giờ đến, `startWithHash` chỉ gọi 1 lần, kết quả `getCatalog` về muộn vẫn hồi phục UI).
- **Việc 2 (ghi `DEPLOYMENT_ID`, link web và script `gas:deploy`)**:
  - Tạo `apps-script/deploy.mjs` giữ hằng `DEPLOYMENT_ID = 'AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg'` (không đọc `.clasp.json`), tự build, `clasp push -f`, rồi `clasp deploy --deploymentId ... --description ...` (nhận mô tả từ tham số CLI hoặc mặc định theo ngày giờ).
  - Cập nhật `package.json` (`"gas:deploy": "node apps-script/deploy.mjs"`) và ghi `DEPLOYMENT_ID`, link web, lệnh cập nhật vào `README.md`.
- Commit `docs/briefs/reviews/I-review.md` và `docs/briefs/prompts/I-2.md`.

## 2. Tiêu chí nghiệm thu

| Tiêu chí | Trạng thái | Cách kiểm tra & kết quả |
|---|---|---|
| `getLocation` tối đa 1,5s, `startWithHash` chỉ chạy 1 lần dù callback đến muộn | Đạt | `callOnceWithTimeout` + 3 test trong `apps-script/__tests__/async-guard.test.ts` |
| `getCatalog` tối đa 25s, quá hạn hiện hộp lỗi, kết quả về muộn vẫn hiển thị và ẩn hộp lỗi | Đạt | `callWithDeadline` + `client.ts` (`errorBox.classList.add('hidden')`) + 3 test trong `apps-script/__tests__/async-guard.test.ts` |
| Hộp lỗi có hướng dẫn mở cửa sổ ẩn danh khi đăng nhập nhiều tài khoản Google | Đạt | Đã thêm đoạn hướng dẫn trong `#errorBox` của `apps-script/src/web/index.html` |
| Ghi `DEPLOYMENT_ID`, link web vào `README.md` và thêm `apps-script/deploy.mjs` cho `npm run gas:deploy` | Đạt | `README.md`, `apps-script/deploy.mjs`, `package.json` |
| `npm run check` và `npm run gas:build` đạt | Đạt | `tsc --noEmit`, `eslint .`, `prettier --check .`, `vitest run` (**114/114 test** trên 13 file test) và `npm run gas:build` đều đạt |
| Commit `I-review.md`, `I-2.md` và không merge vào `main` | Đạt | Thực hiện trên nhánh `feat/s2-3-web` |

## 3. Lệnh chủ dự án cần chạy để cập nhật Web App

Mở PowerShell tại thư mục dự án (`d:\Dev\AI\ctn-library`) và chạy:

```powershell
npm run gas:deploy
```

*(Hoặc kèm mô tả phiên bản: `npm run gas:deploy -- "v2"`.)*

Sau khi chạy xong, mở link web:
https://script.google.com/macros/s/AKfycbxAcdRcL5DAqj4rLHw24xVAX5Uqpy-2xS67cVSZuZECPWLhCVzAzA3bQ997hx4XC2yfwg/exec

- Nếu mở trên trình duyệt đang đăng nhập nhiều tài khoản Google và bị Google chặn `postMessage`, sau 25 giây trang sẽ hiện rõ thông báo lỗi kèm hướng dẫn mở trong cửa sổ ẩn danh.
- Mở trong cửa sổ ẩn danh (chỉ đăng nhập 1 tài khoản đã được chia sẻ kho) để xác nhận tải danh mục, tìm `"rung chuong"`, mở `mp3`/`mp4`/`PDF`.

## 4. Quyết định kỹ thuật và lý do

- Tách `callOnceWithTimeout` và `callWithDeadline` nhận `TimerApi` (`setTimeout`/`clearTimeout`) trong `async-guard.ts` để test 100% hành vi timeout/late-callback tức thời trong Vitest mà không cần chờ thật 1,5s hay 25s.
- `apps-script/deploy.mjs` giữ `DEPLOYMENT_ID` dạng hằng nguồn (không phải bí mật, không đọc `.clasp.json`) để chỉ cần 1 lệnh `npm run gas:deploy` là luôn đẩy bản mới lên đúng đường link web cố định.

## 5. Rủi ro hoặc việc còn dở

- Lỗi `dropping postMessage` khi đăng nhập nhiều tài khoản Google là hạn chế nền tảng của Google Apps Script Web App (`HtmlService`); bản sửa giúp trang không còn treo trắng vô hạn mà báo lỗi rõ ràng kèm hướng dẫn mở cửa sổ ẩn danh.
- Chờ chủ dự án chạy `npm run gas:deploy` và thử lại trước khi PM merge `feat/s2-3-web` vào `main`.
