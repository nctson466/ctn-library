import { executeUndo } from './journal';
import { runPrepareLibrary } from './scanner';
import type { PrepareOptions } from './types';

export interface ParsedCliCommand {
  mode: 'prepare' | 'undo' | 'help';
  prepareOptions?: PrepareOptions;
  undoJournalPath?: string;
}

export function parseCliArgs(argv: readonly string[]): ParsedCliCommand {
  let rootDir = '';
  let quarantineDir = '';
  let reportDir: string | undefined;
  let undoJournalPath = '';
  let apply = false;
  let noHash = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (arg === '--help' || arg === '-h') {
      help = true;
    } else if (arg === '--apply') {
      apply = true;
    } else if (arg === '--no-hash') {
      noHash = true;
    } else if (arg === '--root') {
      rootDir = argv[++i] ?? '';
    } else if (arg === '--quarantine') {
      quarantineDir = argv[++i] ?? '';
    } else if (arg === '--report-dir') {
      reportDir = argv[++i] ?? '';
    } else if (arg === '--undo') {
      undoJournalPath = argv[++i] ?? '';
    } else {
      throw new Error(`Tham số không hợp lệ: "${arg}". Chạy với --help để xem hướng dẫn.`);
    }
  }

  if (help) {
    return { mode: 'help' };
  }

  if (undoJournalPath) {
    if (rootDir || quarantineDir || apply) {
      throw new Error(
        'Khi dùng --undo <nhat-ky.jsonl>, không truyền kèm --root, --quarantine hay --apply.',
      );
    }
    return { mode: 'undo', undoJournalPath };
  }

  if (!rootDir.trim() || !quarantineDir.trim()) {
    throw new Error(
      'Thiếu tham số bắt buộc: cần truyền đủ --root "<thư mục kho>" và --quarantine "<thư mục cách ly>".',
    );
  }

  return {
    mode: 'prepare',
    prepareOptions: {
      rootDir: rootDir.trim(),
      quarantineDir: quarantineDir.trim(),
      apply,
      noHash,
      reportDir: reportDir?.trim() || undefined,
    },
  };
}

function printHelp(): void {
  console.log(
    [
      'Công cụ dọn kho tài nguyên CTN trước khi đồng bộ lên Google Drive:',
      '',
      '  1. Chạy thử (mặc định - không thay đổi bất kỳ file nào):',
      '     npm run prepare-library -- --root "D:\\CTN" --quarantine "D:\\CTN-cach-ly"',
      '',
      '  2. Làm thật (giải nén ZIP, chuyển file thực thi & rác sang cách ly):',
      '     npm run prepare-library -- --root "D:\\CTN" --quarantine "D:\\CTN-cach-ly" --apply',
      '',
      '  3. Hoàn tác lần làm thật:',
      '     npm run prepare-library -- --undo "D:\\CTN-cach-ly\\<thời-điểm>\\nhat-ky.jsonl"',
      '',
      '  Tùy chọn thêm: --no-hash (bỏ băm MD5 tìm trùng để chạy nhanh), --report-dir "<thư mục>"',
    ].join('\n'),
  );
}

export async function runCli(argv: readonly string[]): Promise<number> {
  try {
    const parsed = parseCliArgs(argv);
    if (parsed.mode === 'help') {
      printHelp();
      return 0;
    }

    if (parsed.mode === 'undo') {
      const undoRes = await executeUndo(parsed.undoJournalPath!);
      console.log('\n=== HOÀN TÁC DỌN KHO CTN ===');
      console.log(`- Đã khôi phục về chỗ cũ: ${undoRes.restoredFiles} file`);
      console.log(`- Đã dọn thư mục giải nén: ${undoRes.removedExtractedDirs} thư mục`);
      if (undoRes.skippedWarnings.length > 0) {
        console.log(`- Cảnh báo bỏ qua (${undoRes.skippedWarnings.length}):`);
        for (const w of undoRes.skippedWarnings) {
          console.log(`  ! ${w}`);
        }
      }
      return 0;
    }

    const res = await runPrepareLibrary(parsed.prepareOptions!);
    console.log(`\n=== KẾT QUẢ ${res.apply ? 'LÀM THẬT (--apply)' : 'CHẠY THỬ (dry-run)'} ===`);
    console.log(`- Thời gian chạy: ${(res.elapsedMs / 1000).toFixed(1)} giây`);
    console.log(`- Tổng số file sạch: ${res.totalActiveFiles} file`);
    console.log(`- Số ZIP ${res.apply ? 'đã' : 'sẽ'} giải nén: ${res.zipOutcomes.length}`);
    console.log(
      `- Mục cần xem tay (ZIP lỗi/mật khẩu/lồng, RAR/7z): ${res.manualReviewItems.length}`,
    );
    console.log(`- File cách ly: ${res.quarantinedItems.length}`);
    console.log(
      `- Nhóm file trùng MD5: ${res.noHash ? '(bỏ qua do --no-hash)' : res.duplicateGroups.length}`,
    );
    console.log(`- Báo cáo chi tiết: ${res.reportMdPath}`);
    console.log(`- Bảng CSV (Excel): ${res.detailCsvPath}`);
    if (res.journalPath) {
      console.log(`- Nhật ký hoàn tác: ${res.journalPath}`);
    }
    return 0;
  } catch (err) {
    console.error('\n[prepare-library] Lỗi:', err instanceof Error ? err.message : String(err));
    return 1;
  }
}
