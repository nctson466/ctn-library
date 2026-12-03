# Sprint 3 – Dọn kho trên máy (Brief J) và các việc còn lại

Đọc `AGENTS.md` và `docs/WORKFLOW.md` trước. Từ Brief J, **chủ dự án tự duyệt** plan và nghiệm thu theo
`docs/briefs/HUONG-DAN-TU-DUYET.md`; PM chỉ được hỏi khi chủ dự án cần.

---

## Brief J · [S3-0] Script dọn kho trên máy trước khi đẩy lên Drive

### Bối cảnh
Kho thật nằm ở `D:\CTN` (khoảng 200 GB) trên máy Windows của chủ dự án. Trước khi đẩy lên Drive bằng Google Drive
for desktop (việc S3-2), cần dọn: **giải nén ZIP** (trên Drive không xem/tìm được file bên trong ZIP), **cách ly file
thực thi** (.exe…) và **rác hệ thống**, và **báo cáo** file trùng, tên file có vấn đề. Script chỉ chạy trên máy,
không gọi Google.

### Vị trí code
- `tools/prepare-library/` (TypeScript, Node 22, chạy bằng `npm run prepare-library -- <tham số>`).
- Dùng lại `src/shared` (`isIgnoredFile`, `kindFromName`, `normalize`). Thư viện miễn phí được phép:
  `yauzl` (đọc ZIP) hoặc `fflate`, `iconv-lite` (giải mã tên file trong ZIP). Không thư viện có phí, không gọi mạng.

### Lệnh
```
npm run prepare-library -- --root "D:\CTN" --quarantine "D:\CTN-cach-ly"           # chạy thử (mặc định)
npm run prepare-library -- --root "D:\CTN" --quarantine "D:\CTN-cach-ly" --apply   # làm thật
npm run prepare-library -- --undo "D:\CTN-cach-ly\2026-12-05_1030\nhat-ky.jsonl"    # hoàn tác lần làm thật
```
Tùy chọn: `--no-hash` (bỏ tính MD5 để chạy nhanh, khi đó không báo trùng), `--report-dir <thư mục>`
(mặc định `<quarantine>\<thời điểm>\`).

### Yêu cầu
1. **Mặc định là chạy thử (dry-run):** không đổi bất kỳ file nào, chỉ ghi báo cáo. `--apply` mới làm thật.
2. **Không bao giờ xóa file.** Mọi thứ bị bỏ ra đều **di chuyển** vào `--quarantine`, giữ nguyên đường dẫn tương đối.
   Script từ chối chạy nếu thư mục cách ly nằm **bên trong** `--root` (nếu không, Drive sẽ đẩy cả nó lên).
3. **ZIP** (`.zip`, không phân biệt hoa thường):
   - Giải nén vào thư mục cùng cấp, tên = tên ZIP bỏ đuôi. Nếu tên đã tồn tại → thêm ` (giai nen)`, rồi ` (giai nen 2)`…
     **không bao giờ ghi đè** file có sẵn.
   - Giải nén vào thư mục tạm `<tên>.ctn-partial`, kiểm tra CRC từng file, xong hết mới đổi tên thành thư mục thật
     (đang dở thì không để lại thư mục trông như "xong").
   - Chặn "zip slip": mục có `..`, đường dẫn tuyệt đối, ổ đĩa (`C:`) → bỏ qua mục đó và báo lỗi.
   - **Tên tiếng Việt trong ZIP:** nếu ZIP có cờ UTF-8 thì dùng UTF-8; nếu không, thử lần lượt `cp1258`, `cp437`,
     `windows-1252` và chọn cách giải mã hợp lệ nhất (có dấu tiếng Việt hợp lệ, không có ký tự lỗi). Báo cáo ghi rõ
     ZIP nào phải đoán mã và tên sau khi giải mã để chủ dự án kiểm tra bằng mắt.
   - ZIP có mật khẩu, hỏng, hoặc ZIP nằm trong ZIP: không giải nén (ZIP lồng chỉ báo cáo), ghi vào mục "Cần xem tay".
   - Giải nén thành công → **di chuyển ZIP gốc** vào thư mục cách ly.
   - Bên trong ZIP có file thực thi hoặc rác → không giải nén các mục đó, ghi báo cáo.
4. **File thực thi** (`.exe .msi .bat .cmd .com .scr .vbs .ps1 .jar .apk .dll .lnk .url`) → di chuyển vào cách ly.
5. **Rác hệ thống** theo `isIgnoredFile` (Thumbs.db, desktop.ini…) và file `~$*` (file khóa của Office) → cách ly.
   Thư mục rỗng sau khi dọn: chỉ báo cáo, không xóa.
6. **Chỉ báo cáo, không tự sửa:**
   - File trùng theo MD5 + kích thước (đọc từng file theo luồng, không nạp cả file vào bộ nhớ).
   - Đường dẫn dài > 240 ký tự, tên có khoảng trắng hoặc dấu chấm ở cuối, tên có ký tự `< > : " | ? *`.
   - File 0 byte, file > 5 GB.
   - Tên không ở dạng Unicode NFC (tiếng Việt gõ kiểu tổ hợp) – ghi tên gốc và tên NFC đề xuất.
7. **Báo cáo** (tiếng Việt), ghi trong thư mục báo cáo:
   - `bao-cao.md`: tóm tắt (tổng số file, dung lượng theo loại, số ZIP sẽ/đã giải nén, dung lượng tăng thêm sau giải
     nén, số file cách ly, số nhóm trùng và dung lượng dư), sau đó từng mục ở yêu cầu 3–6. Danh sách dài hơn 50 dòng
     thì trong `.md` chỉ ghi 50 dòng đầu, đầy đủ nằm trong CSV.
   - `chi-tiet.csv` (UTF-8 có BOM để Excel đọc đúng tiếng Việt): mỗi dòng một hành động hoặc một vấn đề:
     `loai, duong_dan, kich_thuoc, hanh_dong, ghi_chu`.
   - In ra màn hình bản tóm tắt ngắn và đường dẫn báo cáo.
8. **Nhật ký và hoàn tác:** khi `--apply`, mỗi hành động ghi ngay một dòng vào `nhat-ky.jsonl` (trước khi làm: ý định;
   sau khi làm: kết quả). `--undo` đọc nhật ký từ cuối lên: đưa file cách ly về chỗ cũ, xóa các thư mục đã giải nén
   **chỉ khi** nội dung còn đúng như lúc giải nén (so kích thước); không khớp thì bỏ qua và báo. Undo chính là ngoại lệ
   duy nhất được xóa, và chỉ xóa thứ do script tạo ra.
9. **Chạy lại an toàn:** chạy `--apply` lần hai trên cùng thư mục không làm gì thêm (ZIP đã cách ly, thư mục giải
   nén đã có). Bị ngắt giữa chừng (tắt máy) → lần chạy sau dọn thư mục `.ctn-partial` dở và làm tiếp.
10. **Chạy được trên Windows:** đường dẫn có dấu tiếng Việt, khoảng trắng, đường dẫn dài (dùng tiền tố `\\?\` khi cần).
    Di chuyển giữa hai ổ đĩa khác nhau thì copy rồi kiểm tra kích thước rồi mới xóa bản gốc (đây là "di chuyển",
    không phải xóa dữ liệu).

### Phạm vi
- **Được sửa:** `tools/prepare-library/**`, `package.json` (thêm script, thư viện), `README.md`, test.
- **Không được:** chạy script lên `D:\CTN` hoặc bất kỳ thư mục thật nào của chủ dự án; agent chỉ chạy trên thư mục
  thử tự tạo trong thư mục tạm của hệ điều hành. Không đụng `apps-script/`.

### Tiêu chí nghiệm thu
- [ ] `npm run check` đạt; test dùng thư mục tạm, tự tạo ZIP mẫu bằng code (không commit file ZIP lớn).
- [ ] Test bắt buộc: dry-run không đổi gì (so ảnh chụp cây thư mục trước/sau); apply giải nén đúng, ZIP và .exe vào
      cách ly đúng đường dẫn; không ghi đè khi trùng tên; zip slip bị chặn; ZIP hỏng / có mật khẩu / lồng nhau vào
      "Cần xem tay"; tên tiếng Việt trong ZIP không cờ UTF-8 (cp1258) giải mã đúng; chạy apply 2 lần không đổi thêm;
      ngắt giữa chừng rồi chạy lại vẫn đúng; undo đưa về đúng như trước (so cây thư mục + MD5); từ chối khi thư mục
      cách ly nằm trong root.
- [ ] Hiệu năng: thư mục thử 5.000 file nhỏ + 20 ZIP chạy dry-run < 60 giây (ghi số đo vào report).
- [ ] README có mục "Dọn kho" hướng dẫn từng bước cho chủ dự án (sao lưu trước, chạy thử, đọc báo cáo, làm thật,
      hoàn tác).

### Chủ dự án tự thử (sau khi nghiệm thu code)
1. **Sao lưu `D:\CTN` sang ổ cứng rời trước** (việc ở mục 6 của kế hoạch).
2. Copy một thư mục nhỏ có ZIP (ví dụ `D:\CTN\04. Đạo lý hay`) ra `D:\thu-don-kho`, chạy thử rồi làm thật trên bản
   copy đó, mở báo cáo xem tên tiếng Việt, chạy `--undo` xem có trở lại như cũ.
3. Đạt rồi mới chạy thử trên toàn bộ `D:\CTN`, đọc `bao-cao.md`, rồi mới `--apply` (việc S3-1).

---

## Các việc sau Brief J (chủ dự án làm, không cần agent)
| Mã | Việc |
|---|---|
| S3-1 | Chạy J trên `D:\CTN`: chạy thử → đọc báo cáo → `--apply` |
| S3-2 | Google Drive for desktop: đẩy `D:\CTN` vào `CTN-Library` |
| S3-3 | Tab Cấu hình: đổi `ROOT_FOLDER_ID` sang `CTN-Library`, CTN → Đồng bộ ngay, đối chiếu số file |
| S3-4 | Xử lý file trùng theo tab Trùng lặp |
| S3-5 | Chia sẻ quyền: Người xem cho thành viên, Người chỉnh sửa cho người đóng góp |
| S3-6 | UAT với 5–10 thành viên |
| S3-7 | Gom lỗi UAT thành brief sửa (xem mục "Viết brief sửa lỗi" trong HUONG-DAN-TU-DUYET.md) |

Lỗi nhỏ đã biết, gom vào S3-7: ô tìm kiếm trên web hiện 2 nút xóa.
