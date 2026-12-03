# Brief D – Dữ liệu mẫu cho test (lấy từ D:\CTN thật)

Đường dẫn tính từ gốc thư mục kho (`CTN-Library`). Hàm `tagsFromPath(path)` nhận đường dẫn file đầy đủ
(dùng được cả `/` và `\`) và trả danh sách tag theo thứ tự từ ngoài vào trong.

## Quy tắc gán tag (S0-5)

1. Bỏ tên file (đoạn cuối), mỗi thư mục còn lại thành một tag ứng viên.
2. Bỏ tiền tố số 1–3 chữ số ở đầu tên thư mục, kèm dấu `.` `)` `-` `_` hoặc khoảng trắng phía sau:
   `02. Nhạc SP - CTN` → `Nhạc SP - CTN`, `6 NhacDangHoa` → `NhacDangHoa`, `010. CHỜ ANH 2026` → `CHỜ ANH 2026`.
   **Không** bỏ số 4 chữ số (năm): thư mục `2026` giữ nguyên là tag `2026`.
3. Giữ nguyên tên có ngoặc hoặc ngày: `[24.05.2026] Lễ Phật Đản Chùa Linh Quang`.
4. Bỏ các thư mục vô nghĩa (so sánh trên tên đã bỏ dấu): `new folder`, `new folder (2)`…, `cu` (thư mục "Cũ").
5. Bỏ thư mục "một bài" ở cuối: nếu mọi từ của tên thư mục cuối (đã bỏ dấu, đã bỏ tiền tố số) đều có trong tên file
   (đã bỏ dấu, đã bỏ tiền tố số, đã bỏ đuôi) thì không lấy thư mục đó làm tag.
6. Khử trùng theo tên đã bỏ dấu (`Khoá hè` và `Khóa hè` là một tag), giữ cách viết của lần gặp đầu tiên.

## Bảng kiểm thử `tagsFromPath`

| # | Đường dẫn | Tag mong đợi |
|---|---|---|
| 1 | `00. Common/6 NhacDangHoa/01. DÂNG HOA 2026.mp3` | `Common`, `NhacDangHoa` |
| 2 | `00. Common/KHAI GIẢNG/CUNG NGHINH/1 Chuông trống Bát Nhã.mp3` | `Common`, `KHAI GIẢNG`, `CUNG NGHINH` |
| 3 | `00. Common/Học võ/BackGround/logoPQQ3.png` | `Common`, `Học võ`, `BackGround` |
| 4 | `00. Common/ĐÊM TRI ÂN/Tri ân Cha Mẹ/1 BACKGROUND ƯỚC MƠ CỦA MẸ .mp4` | `Common`, `ĐÊM TRI ÂN`, `Tri ân Cha Mẹ` |
| 5 | `00. Common/NHẠC HOẠT NÁO, TRÒ CHƠI LỚN/A Ram Sam Sam - The Kiboomers Silly Songs for Kids - Fun Action Song Dance - YouTube.mp4` | `Common`, `NHẠC HOẠT NÁO, TRÒ CHƠI LỚN` |
| 6 | `00. Common/Nhạc Chờ/SPKY/NHẠC HÒA TẤU/nuong-chieu-sheet.pdf` | `Common`, `Nhạc Chờ`, `SPKY`, `NHẠC HÒA TẤU` |
| 7 | `00. Common/VULAN/NHAC SP 2/NHAC MOI 2026/010. CHỜ ANH 2026/010. CHỜ ANH 2026.pdf` | `Common`, `VULAN`, `NHAC SP 2`, `NHAC MOI 2026` |
| 8 | `00. Common/VULAN/NHAC SP 2/NHAC MOI 2026/019. DÂNG HOA 2026/019. DÂNG HOA edited 2026.pdf` | `Common`, `VULAN`, `NHAC SP 2`, `NHAC MOI 2026` |
| 9 | `01. Ảnh giới thiệu CTN - Chùa - SP/7. Khóa Thiền Pháp Vân 10-2025/1. Cổng chùa 1.jpg` | `Ảnh giới thiệu CTN - Chùa - SP`, `Khóa Thiền Pháp Vân 10-2025` |
| 10 | `01. Ảnh giới thiệu CTN - Chùa - SP/[24.05.2026] Lễ Phật Đản Chùa Linh Quang/1. Phóng sinh (1).JPG` | `Ảnh giới thiệu CTN - Chùa - SP`, `[24.05.2026] Lễ Phật Đản Chùa Linh Quang` |
| 11 | `01. Ảnh giới thiệu CTN - Chùa - SP/A Logo CTN.jpg` | `Ảnh giới thiệu CTN - Chùa - SP` |
| 12 | `02. Nhạc SP - CTN/02. Nhạc Nghi Lễ (Quốc ca, Đạo ca, Chuông Trống Bát Nhã)/00. Chuông Trống Bát Nhã_Phat Giao.mp3` | `Nhạc SP - CTN`, `Nhạc Nghi Lễ (Quốc ca, Đạo ca, Chuông Trống Bát Nhã)` |
| 13 | `02. Nhạc SP - CTN/03. Nhạc Chờ/Bat dau Once Upon A Time.wav` | `Nhạc SP - CTN`, `Nhạc Chờ` |
| 14 | `04. Đạo lý hay/New folder/abc.jpg` | `Đạo lý hay` |
| 15 | `05. Bồ Đề/Cũ/V1 - (NEW 2026) - GIỚI THIỆU CTN - HƯỚNG DẪN THIỀN.pptx` | `Bồ Đề` |
| 16 | `05. Bồ Đề/2026/Tu tập/video.mp4` | `Bồ Đề`, `2026`, `Tu tập` |
| 17 | `06. Tứ Kỳ/playlist/(Demo) MÃI MÃI THEO BƯỚC CHÂN NGƯỜI.mp3` | `Tứ Kỳ`, `playlist` |
| 18 | `Thánh Độ Mệnh/ANURUDDHA - 3.png` | `Thánh Độ Mệnh` |
| 19 | `Slide/(NEW 2026) - GIỚI THIỆU CTN - HƯỚNG DẪN THIỀN.pptx` | `Slide` |
| 20 | `Khoá hè - Lớp học đạo đức/Lớp học đạo đức - Chùa Vệ Linh/01. Lời cầu nguyện buổi sáng KH.pptx` | `Khoá hè - Lớp học đạo đức`, `Lớp học đạo đức - Chùa Vệ Linh` |
| 21 | `00. Common/Notes.txt` | `Common` |
| 22 | `02. Nhạc SP - CTN\03. Nhạc Chờ\a.mp3` (dấu `\` kiểu Windows) | `Nhạc SP - CTN`, `Nhạc Chờ` |
| 23 | `video.mp4` (nằm ngay gốc) | *(rỗng)* |
| 24 | Đường dẫn số 13 viết ở dạng Unicode NFD | giống hệt số 13 |

## Bảng kiểm thử `normalize`

| Đầu vào | Kết quả |
|---|---|
| `Kinh Hòa Bình` | `kinh hoa binh` |
| `ĐÊM TRI ÂN` | `dem tri an` |
| `Khoá hè` và `Khóa hè` | cả hai → `khoa he` |
| `Nhạc Nghi Lễ (Quốc ca, Đạo ca, Chuông Trống Bát Nhã)` | `nhac nghi le quoc ca dao ca chuong trong bat nha` |
| `  Nhạc   Chờ  ` | `nhac cho` |
| `Chuông Trống Bát Nhã_Phat Giao` | `chuong trong bat nha phat giao` |
| Chuỗi NFD của `Đạo lý hay` | `dao ly hay` |

## Bảng kiểm thử `kindFromName` và `isIgnoredFile`

| Tên file | kind | Bỏ qua? |
|---|---|---|
| `1. Phóng sinh (1).JPG` | image | không |
| `ANURUDDHA - 3.png`, `a.jfif`, `b.jpeg` | image | không |
| `Bat dau Once Upon A Time.wav`, `x.mp3`, `y.m4a` | audio | không |
| `3 VIDEO PHAT.mp4`, `clip.mov` | video | không |
| `nuong-chieu-sheet.pdf` | pdf | không |
| `QUY Y.pptx`, `Notes.txt`, `a.docx` | doc | không |
| `bai.mscz` | other | không |
| `AlbumArtSmall.jpg`, `Folder.jpg`, `desktop.ini`, `Thumbs.db`, `.DS_Store` | – | **có** |
| `abc.mp3.ctn-partial` | – | **có** |
