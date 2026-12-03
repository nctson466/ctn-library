import { describe, expect, it } from 'vitest';
import { tagsFromPath } from '../tagging';

describe('tagsFromPath (brief-d-test-cases)', () => {
  const cases: Array<[number, string, string[]]> = [
    [1, '00. Common/6 NhacDangHoa/01. DÂNG HOA 2026.mp3', ['Common', 'NhacDangHoa']],
    [
      2,
      '00. Common/KHAI GIẢNG/CUNG NGHINH/1 Chuông trống Bát Nhã.mp3',
      ['Common', 'KHAI GIẢNG', 'CUNG NGHINH'],
    ],
    [3, '00. Common/Học võ/BackGround/logoPQQ3.png', ['Common', 'Học võ', 'BackGround']],
    [
      4,
      '00. Common/ĐÊM TRI ÂN/Tri ân Cha Mẹ/1 BACKGROUND ƯỚC MƠ CỦA MẸ .mp4',
      ['Common', 'ĐÊM TRI ÂN', 'Tri ân Cha Mẹ'],
    ],
    [
      5,
      '00. Common/NHẠC HOẠT NÁO, TRÒ CHƠI LỚN/A Ram Sam Sam - The Kiboomers Silly Songs for Kids - Fun Action Song Dance - YouTube.mp4',
      ['Common', 'NHẠC HOẠT NÁO, TRÒ CHƠI LỚN'],
    ],
    [
      6,
      '00. Common/Nhạc Chờ/SPKY/NHẠC HÒA TẤU/nuong-chieu-sheet.pdf',
      ['Common', 'Nhạc Chờ', 'SPKY', 'NHẠC HÒA TẤU'],
    ],
    [
      7,
      '00. Common/VULAN/NHAC SP 2/NHAC MOI 2026/010. CHỜ ANH 2026/010. CHỜ ANH 2026.pdf',
      ['Common', 'VULAN', 'NHAC SP 2', 'NHAC MOI 2026'],
    ],
    [
      8,
      '00. Common/VULAN/NHAC SP 2/NHAC MOI 2026/019. DÂNG HOA 2026/019. DÂNG HOA edited 2026.pdf',
      ['Common', 'VULAN', 'NHAC SP 2', 'NHAC MOI 2026'],
    ],
    [
      9,
      '01. Ảnh giới thiệu CTN - Chùa - SP/7. Khóa Thiền Pháp Vân 10-2025/1. Cổng chùa 1.jpg',
      ['Ảnh giới thiệu CTN - Chùa - SP', 'Khóa Thiền Pháp Vân 10-2025'],
    ],
    [
      10,
      '01. Ảnh giới thiệu CTN - Chùa - SP/[24.05.2026] Lễ Phật Đản Chùa Linh Quang/1. Phóng sinh (1).JPG',
      ['Ảnh giới thiệu CTN - Chùa - SP', '[24.05.2026] Lễ Phật Đản Chùa Linh Quang'],
    ],
    [11, '01. Ảnh giới thiệu CTN - Chùa - SP/A Logo CTN.jpg', ['Ảnh giới thiệu CTN - Chùa - SP']],
    [
      12,
      '02. Nhạc SP - CTN/02. Nhạc Nghi Lễ (Quốc ca, Đạo ca, Chuông Trống Bát Nhã)/00. Chuông Trống Bát Nhã_Phat Giao.mp3',
      ['Nhạc SP - CTN', 'Nhạc Nghi Lễ (Quốc ca, Đạo ca, Chuông Trống Bát Nhã)'],
    ],
    [
      13,
      '02. Nhạc SP - CTN/03. Nhạc Chờ/Bat dau Once Upon A Time.wav',
      ['Nhạc SP - CTN', 'Nhạc Chờ'],
    ],
    [14, '04. Đạo lý hay/New folder/abc.jpg', ['Đạo lý hay']],
    [15, '05. Bồ Đề/Cũ/V1 - (NEW 2026) - GIỚI THIỆU CTN - HƯỚNG DẪN THIỀN.pptx', ['Bồ Đề']],
    [16, '05. Bồ Đề/2026/Tu tập/video.mp4', ['Bồ Đề', '2026', 'Tu tập']],
    [17, '06. Tứ Kỳ/playlist/(Demo) MÃI MÃI THEO BƯỚC CHÂN NGƯỜI.mp3', ['Tứ Kỳ', 'playlist']],
    [18, 'Thánh Độ Mệnh/ANURUDDHA - 3.png', ['Thánh Độ Mệnh']],
    [19, 'Slide/(NEW 2026) - GIỚI THIỆU CTN - HƯỚNG DẪN THIỀN.pptx', ['Slide']],
    [
      20,
      'Khoá hè - Lớp học đạo đức/Lớp học đạo đức - Chùa Vệ Linh/01. Lời cầu nguyện buổi sáng KH.pptx',
      ['Khoá hè - Lớp học đạo đức', 'Lớp học đạo đức - Chùa Vệ Linh'],
    ],
    [21, '00. Common/Notes.txt', ['Common']],
    [22, '02. Nhạc SP - CTN\\03. Nhạc Chờ\\a.mp3', ['Nhạc SP - CTN', 'Nhạc Chờ']],
    [23, 'video.mp4', []],
    [
      24,
      '02. Nhạc SP - CTN/03. Nhạc Chờ/Bat dau Once Upon A Time.wav'.normalize('NFD'),
      ['Nhạc SP - CTN', 'Nhạc Chờ'],
    ],
  ];

  it.each(cases)('case #%i: %s', (_id, path, expected) => {
    expect(tagsFromPath(path)).toEqual(expected);
  });

  it('ignores numbered New folder variants (rule 4)', () => {
    expect(tagsFromPath('04. Đạo lý hay/New folder (2)/abc.jpg')).toEqual(['Đạo lý hay']);
    expect(tagsFromPath('04. Đạo lý hay/New Folder (10)/abc.jpg')).toEqual(['Đạo lý hay']);
  });

  it('deduplicates tags by normalized form keeping first spelling (rule 6)', () => {
    expect(tagsFromPath('Khoá hè/Khóa hè/bai1.mp3')).toEqual(['Khoá hè']);
  });
});
