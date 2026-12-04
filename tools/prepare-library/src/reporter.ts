import { mkdir, writeFile } from 'node:fs/promises';
import { FILE_KINDS, type FileKind } from '../../../src/shared/files';
import type { CsvDetailRow, PrepareRunResult } from './types';
import { toFsPath } from './win-fs';

const KIND_LABELS_VN: Readonly<Record<FileKind, string>> = {
  audio: 'Nhạc (Audio)',
  video: 'Video',
  image: 'Ảnh',
  pdf: 'PDF',
  doc: 'Tài liệu / Slide',
  other: 'Khác',
};

const MAX_MD_LIST_ROWS = 50;

function formatBytesHuman(bytes: number): string {
  if (bytes <= 0) return '0 B';
  const mb = bytes / (1024 * 1024);
  if (mb >= 1024) {
    return `${(mb / 1024).toFixed(2).replace('.', ',')} GB`;
  }
  if (mb >= 0.1) {
    return `${mb.toFixed(2).replace('.', ',')} MB`;
  }
  return `${(bytes / 1024).toFixed(1).replace('.', ',')} KB`;
}

function escapeCsvCell(value: string | number): string {
  if (typeof value === 'number') {
    return String(value);
  }
  if (!value) {
    return '';
  }
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function buildDetailCsvContent(rows: readonly CsvDetailRow[]): string {
  const header = 'loai,duong_dan,kich_thuoc,hanh_dong,ghi_chu';
  const lines = [header];
  for (const r of rows) {
    lines.push(
      [
        escapeCsvCell(r.loai),
        escapeCsvCell(r.duong_dan),
        escapeCsvCell(r.kich_thuoc),
        escapeCsvCell(r.hanh_dong),
        escapeCsvCell(r.ghi_chu),
      ].join(','),
    );
  }
  // Prepend UTF-8 BOM (\uFEFF) so Microsoft Excel on Windows opens Vietnamese accents properly
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

function appendCappedList(out: string[], items: readonly string[], emptyMessage: string): void {
  if (items.length === 0) {
    out.push(`- ${emptyMessage}`);
    return;
  }
  const shown = items.slice(0, MAX_MD_LIST_ROWS);
  for (const line of shown) {
    out.push(line);
  }
  if (items.length > MAX_MD_LIST_ROWS) {
    out.push(
      `- *(Còn **${items.length - MAX_MD_LIST_ROWS}** mục nữa — xem danh sách đầy đủ trong file \`chi-tiet.csv\`)*`,
    );
  }
}

export function buildMarkdownReport(res: PrepareRunResult): string {
  const modeLabel = res.apply
    ? 'LÀM THẬT (--apply) – Đã giải nén và di chuyển file cách ly'
    : 'CHẠY THỬ (dry-run) – Chưa thay đổi bất kỳ file nào trên ổ đĩa';

  const totalExtractedFiles = res.zipOutcomes.reduce((s, z) => s + z.extractedFileCount, 0);
  const totalExtractedBytes = res.zipOutcomes.reduce((s, z) => s + z.extractedTotalBytes, 0);
  const totalOriginalZipBytes = res.zipOutcomes.reduce((s, z) => s + z.zipSizeBytes, 0);
  const netDeltaBytes = Math.max(0, totalExtractedBytes - totalOriginalZipBytes);

  const exeCount = res.quarantinedItems.filter((q) => q.category === 'executable').length;
  const junkCount = res.quarantinedItems.filter((q) => q.category === 'junk').length;
  const zipMovedCount = res.quarantinedItems.filter((q) => q.category === 'zip_original').length;

  const totalDupWasted = res.duplicateGroups.reduce((s, g) => s + g.wastedBytes, 0);

  const lines: string[] = [];
  lines.push('# Báo cáo kiểm tra & dọn kho tài nguyên CTN');
  lines.push('');
  lines.push(`- **Chế độ chạy:** ${modeLabel}`);
  lines.push(`- **Thư mục kho gốc:** \`${res.rootDir}\``);
  lines.push(`- **Thư mục cách ly / báo cáo:** \`${res.reportDir}\``);
  lines.push(`- **Thời gian xử lý:** ${(res.elapsedMs / 1000).toFixed(1)} giây`);
  if (res.journalPath) {
    lines.push(`- **Nhật ký hoàn tác:** \`${res.journalPath}\``);
  }
  lines.push('');

  lines.push('## 1. Bảng tóm tắt tổng quan');
  lines.push('');
  lines.push('| Hạng mục | Số lượng | Dung lượng / Ghi chú |');
  lines.push('| --- | --- | --- |');
  lines.push(
    `| Tổng số file sạch trong kho | **${res.totalActiveFiles}** file | **${formatBytesHuman(res.totalActiveBytes)}** |`,
  );
  for (const kind of FILE_KINDS) {
    const info = res.byKind[kind];
    lines.push(
      `| ↳ ${KIND_LABELS_VN[kind]} | ${info.count} file | ${formatBytesHuman(info.bytes)} |`,
    );
  }
  lines.push(
    `| File ZIP ${res.apply ? 'đã' : 'sẽ'} giải nén | **${res.zipOutcomes.length}** ZIP (${totalExtractedFiles} file bên trong) | Tăng thêm khoảng **${formatBytesHuman(netDeltaBytes)}** sau khi chuyển ZIP gốc sang cách ly |`,
  );
  lines.push(
    `| Mục cần chủ dự án xem tay (ZIP lỗi/mật khẩu/lồng, RAR/7z) | **${res.manualReviewItems.length}** mục | Không tự động đụng tới |`,
  );
  lines.push(
    `| File ${res.apply ? 'đã' : 'sẽ'} chuyển vào khu cách ly | **${res.quarantinedItems.length}** file | ${exeCount} file thực thi, ${junkCount} file rác hệ thống, ${zipMovedCount} ZIP gốc |`,
  );
  lines.push(
    `| Nhóm file trùng nhau (MD5 + kích thước) | ${res.noHash ? '*(Đã bỏ qua do bật --no-hash)*' : `**${res.duplicateGroups.length}** nhóm`} | ${res.noHash ? '-' : `Dung lượng dư: **${formatBytesHuman(totalDupWasted)}**`} |`,
  );
  lines.push(
    `| Cảnh báo tên file / kích thước đặc biệt | **${res.pathIssues.length}** mục | Chỉ báo cáo, không tự đổi tên |`,
  );
  lines.push(`| Thư mục trống | **${res.emptyDirs.length}** thư mục | Chỉ báo cáo, không xóa |`);
  lines.push('');

  if (res.cleanedLeftoverPartials.length > 0) {
    lines.push('## 1b. Thư mục tạm `.ctn-partial` từ lần chạy bị ngắt trước đó');
    lines.push('');
    appendCappedList(
      lines,
      res.cleanedLeftoverPartials.map(
        (p) =>
          `- \`${p}\` — ${res.apply ? 'Đã dọn sạch trước khi giải nén lại' : 'Sẽ dọn sạch khi chạy --apply'}`,
      ),
      'Không có.',
    );
    lines.push('');
  }

  lines.push(`## 2. Giải nén file ZIP (${res.zipOutcomes.length} file)`);
  lines.push('');
  appendCappedList(
    lines,
    res.zipOutcomes.map(
      (z) =>
        `- \`${z.zipRelPath}\` (${formatBytesHuman(z.zipSizeBytes)}) → thư mục \`${z.targetRelDir}\` (${z.extractedFileCount} file, ${formatBytesHuman(z.extractedTotalBytes)})${z.guessedEncoding ? ` · **Đoán mã: ${z.guessedEncoding}**` : ''}${z.skippedInsideCount > 0 ? ` · Bỏ qua ${z.skippedInsideCount} file rác/thực thi bên trong` : ''}${z.zipSlipBlockedCount > 0 ? ` · Chặn ${z.zipSlipBlockedCount} mục zip-slip` : ''}`,
    ),
    'Không có file ZIP nào cần giải nén.',
  );
  lines.push('');

  lines.push(
    `## 3. Các file ZIP phải đoán bảng mã tiếng Việt (${res.guessedZipEncodings.length} file – nên kiểm tra bằng mắt)`,
  );
  lines.push('');
  appendCappedList(
    lines,
    res.guessedZipEncodings.map(
      (g) =>
        `- \`${g.zipRelPath}\` → chọn bảng mã **\`${g.encoding}\`** · Ví dụ tên sau giải mã: ${g.sampleDecodedNames.map((n) => `\`${n}\``).join(', ')}`,
    ),
    'Tất cả file ZIP đều có cờ UTF-8 chuẩn hoặc tên không dấu.',
  );
  lines.push('');

  lines.push(`## 4. Mục cần xem tay – Không tự giải nén (${res.manualReviewItems.length} mục)`);
  lines.push('');
  appendCappedList(
    lines,
    res.manualReviewItems.map(
      (m) => `- \`${m.relPath}\` (${formatBytesHuman(m.sizeBytes)}) — **${m.reason}**`,
    ),
    'Không có mục nào cần xử lý tay.',
  );
  lines.push('');

  lines.push(`## 5. File chuyển vào thư mục cách ly (${res.quarantinedItems.length} file)`);
  lines.push('');
  appendCappedList(
    lines,
    res.quarantinedItems.map(
      (q) => `- \`${q.relPath}\` (${formatBytesHuman(q.sizeBytes)}) — ${q.reason}`,
    ),
    'Không có file thực thi hay rác hệ thống nào cần cách ly.',
  );
  lines.push('');

  lines.push(
    `## 6. Nhóm file trùng lặp nội dung (${res.noHash ? 'Đã tắt băm MD5' : `${res.duplicateGroups.length} nhóm`})`,
  );
  lines.push('');
  if (res.noHash) {
    lines.push('- Đã chạy với tùy chọn `--no-hash` nên bỏ qua bước tính MD5 tìm trùng.');
  } else {
    appendCappedList(
      lines,
      res.duplicateGroups.map(
        (d, idx) =>
          `- **Nhóm #${idx + 1}** (dư ${formatBytesHuman(d.wastedBytes)}, mỗi bản ${formatBytesHuman(d.sizeBytes)}): ${d.relPaths.map((p) => `\`${p}\``).join(' · ')}`,
      ),
      'Không phát hiện file trùng lặp.',
    );
  }
  lines.push('');

  lines.push(
    `## 7. Lưu ý về đường dẫn, tên file và kích thước (${res.pathIssues.length} mục – chỉ báo cáo)`,
  );
  lines.push('');
  appendCappedList(
    lines,
    res.pathIssues.map((p) => `- \`${p.relPath}\` — ${p.note}`),
    'Không phát hiện vấn đề nào về đường dẫn hay tên file.',
  );
  lines.push('');

  lines.push(`## 8. Thư mục rỗng (${res.emptyDirs.length} thư mục – giữ nguyên không xóa)`);
  lines.push('');
  appendCappedList(
    lines,
    res.emptyDirs.map((d) => `- \`${d}\``),
    'Không có thư mục rỗng.',
  );
  lines.push('');

  return `${lines.join('\n')}\n`;
}

export async function writeReportFiles(result: PrepareRunResult): Promise<void> {
  await mkdir(toFsPath(result.reportDir), { recursive: true });
  const mdText = buildMarkdownReport(result);
  const csvText = buildDetailCsvContent(result.csvRows);
  await writeFile(toFsPath(result.reportMdPath), mdText, 'utf8');
  await writeFile(toFsPath(result.detailCsvPath), csvText, 'utf8');
}
