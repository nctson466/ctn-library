import { existsSync } from 'node:fs';
import { mkdir, readdir, stat } from 'node:fs/promises';
import { basename, join, relative, resolve, sep } from 'node:path';
import { isIgnoredFile, kindFromName, type FileKind } from '../../../src/shared/files';
import { JournalWriter } from './journal';
import { writeReportFiles } from './reporter';
import type {
  ActiveFileInfo,
  CsvDetailRow,
  DuplicateGroupInfo,
  GuessedZipEncodingInfo,
  ManualReviewItem,
  PathIssueInfo,
  PrepareOptions,
  PrepareRunResult,
  QuarantinedItemInfo,
  ZipOutcomeSummary,
} from './types';
import {
  computeFileMd5Stream,
  findExtractTargetDir,
  findNonCollidingFileDest,
  handleLeftoverPartialDirs,
  isExecutableFileName,
  isManualArchiveFileName,
  isOfficeLockFile,
  isZipFileName,
  safeMoveFile,
  toFsPath,
  validateSafeDirectories,
} from './win-fs';
import { inspectOrExtractZip } from './zip-handler';

const FIVE_GB_BYTES = 5 * 1024 * 1024 * 1024;
const FORBIDDEN_FILENAME_CHARS_RE = /[<>:"|?*]/;
const TRAILING_SPACE_OR_DOT_RE = /[. ]$/;

function formatRunTimestamp(date: Date): string {
  const yyyy = date.getFullYear();
  const mm = String(date.getMonth() + 1).padStart(2, '0');
  const dd = String(date.getDate()).padStart(2, '0');
  const hh = String(date.getHours()).padStart(2, '0');
  const min = String(date.getMinutes()).padStart(2, '0');
  return `${yyyy}-${mm}-${dd}_${hh}${min}`;
}

function chooseUniqueRunDir(quarantineBaseAbs: string, now: Date): string {
  const stamp = formatRunTimestamp(now);
  const first = join(quarantineBaseAbs, stamp);
  if (!existsSync(toFsPath(first))) {
    return first;
  }
  let suffix = 2;
  while (true) {
    const candidate = join(quarantineBaseAbs, `${stamp}_${String(suffix).padStart(2, '0')}`);
    if (!existsSync(toFsPath(candidate))) {
      return candidate;
    }
    suffix++;
  }
}

function checkSegmentAndPathIssues(
  absPath: string,
  relPosixPath: string,
  name: string,
  sizeBytes: number,
  isDirectory: boolean,
  issuesOut: PathIssueInfo[],
  csvOut: CsvDetailRow[],
): void {
  if (absPath.length > 240) {
    const note = `Đường dẫn dài ${absPath.length} ký tự (> 240)`;
    issuesOut.push({ issueType: 'long_path', relPath: relPosixPath, sizeBytes, note });
    csvOut.push({
      loai: 'duong_dan_dai',
      duong_dan: relPosixPath,
      kich_thuoc: isDirectory ? '' : sizeBytes,
      hanh_dong: 'chi_bao_cao',
      ghi_chu: note,
    });
  }

  if (TRAILING_SPACE_OR_DOT_RE.test(name)) {
    const note = 'Tên có khoảng trắng hoặc dấu chấm ở cuối';
    issuesOut.push({
      issueType: 'trailing_space_or_dot',
      relPath: relPosixPath,
      sizeBytes,
      note,
    });
    csvOut.push({
      loai: 'ten_ket_thuc_la',
      duong_dan: relPosixPath,
      kich_thuoc: isDirectory ? '' : sizeBytes,
      hanh_dong: 'chi_bao_cao',
      ghi_chu: note,
    });
  }

  if (FORBIDDEN_FILENAME_CHARS_RE.test(name)) {
    const note = 'Tên chứa ký tự đặc biệt < > : " | ? *';
    issuesOut.push({ issueType: 'invalid_chars', relPath: relPosixPath, sizeBytes, note });
    csvOut.push({
      loai: 'ky_tu_dac_biet',
      duong_dan: relPosixPath,
      kich_thuoc: isDirectory ? '' : sizeBytes,
      hanh_dong: 'chi_bao_cao',
      ghi_chu: note,
    });
  }

  const nfc = name.normalize('NFC');
  if (name !== nfc) {
    const note = `Tên gõ kiểu tổ hợp (chưa NFC) -> đề xuất NFC: "${nfc}"`;
    issuesOut.push({ issueType: 'non_nfc', relPath: relPosixPath, sizeBytes, note });
    csvOut.push({
      loai: 'khong_nfc',
      duong_dan: relPosixPath,
      kich_thuoc: isDirectory ? '' : sizeBytes,
      hanh_dong: 'chi_bao_cao',
      ghi_chu: note,
    });
  }

  if (!isDirectory) {
    if (sizeBytes === 0) {
      const note = 'File rỗng (0 byte)';
      issuesOut.push({ issueType: 'zero_byte', relPath: relPosixPath, sizeBytes: 0, note });
      csvOut.push({
        loai: 'file_0_byte',
        duong_dan: relPosixPath,
        kich_thuoc: 0,
        hanh_dong: 'chi_bao_cao',
        ghi_chu: note,
      });
    } else if (sizeBytes > FIVE_GB_BYTES) {
      const note = 'File lớn hơn 5 GB';
      issuesOut.push({ issueType: 'over_5gb', relPath: relPosixPath, sizeBytes, note });
      csvOut.push({
        loai: 'file_tren_5gb',
        duong_dan: relPosixPath,
        kich_thuoc: sizeBytes,
        hanh_dong: 'chi_bao_cao',
        ghi_chu: note,
      });
    }
  }
}

async function findDuplicateGroupsByStreamingMd5(
  activeFiles: readonly ActiveFileInfo[],
): Promise<DuplicateGroupInfo[]> {
  // Step 1: Pre-bucket by exact byte size (only files sharing identical size > 0 can have same MD5 + size)
  const bySize = new Map<number, ActiveFileInfo[]>();
  for (const file of activeFiles) {
    if (file.virtualFromDryRunZip || file.sizeBytes <= 0) {
      continue;
    }
    const list = bySize.get(file.sizeBytes);
    if (list) {
      list.push(file);
    } else {
      bySize.set(file.sizeBytes, [file]);
    }
  }

  // Step 2: Stream-hash MD5 ONLY for size buckets with >= 2 physical files
  const byMd5Size = new Map<string, { md5: string; sizeBytes: number; relPaths: string[] }>();

  for (const [sizeBytes, candidates] of bySize.entries()) {
    if (candidates.length < 2) continue;

    for (const file of candidates) {
      const md5 = await computeFileMd5Stream(file.absPath);
      const key = `${md5}:${sizeBytes}`;
      const group = byMd5Size.get(key);
      if (group) {
        group.relPaths.push(file.relPath);
      } else {
        byMd5Size.set(key, { md5, sizeBytes, relPaths: [file.relPath] });
      }
    }
  }

  const duplicates: DuplicateGroupInfo[] = [];
  for (const group of byMd5Size.values()) {
    if (group.relPaths.length < 2) continue;
    group.relPaths.sort((a, b) => a.localeCompare(b, 'vi'));
    duplicates.push({
      md5: group.md5,
      sizeBytes: group.sizeBytes,
      wastedBytes: (group.relPaths.length - 1) * group.sizeBytes,
      relPaths: group.relPaths,
    });
  }

  duplicates.sort((a, b) => b.wastedBytes - a.wastedBytes);
  return duplicates;
}

/**
 * Executes a full prepare-library pass (`dry-run` by default, or live when `options.apply === true`).
 */
export async function runPrepareLibrary(options: PrepareOptions): Promise<PrepareRunResult> {
  const startMs = Date.now();
  const rootAbs = resolve(options.rootDir);
  const quarantineBaseAbs = resolve(options.quarantineDir);

  if (!existsSync(toFsPath(rootAbs))) {
    throw new Error(`Không tìm thấy thư mục gốc --root: ${rootAbs}`);
  }
  const rootStat = await stat(toFsPath(rootAbs));
  if (!rootStat.isDirectory()) {
    throw new Error(`Đường dẫn --root không phải là một thư mục: ${rootAbs}`);
  }

  const quarantineRunDir = chooseUniqueRunDir(quarantineBaseAbs, new Date());
  const reportDir = options.reportDir ? resolve(options.reportDir) : quarantineRunDir;

  validateSafeDirectories(rootAbs, quarantineBaseAbs, reportDir);

  const quarantineFilesDir = join(quarantineRunDir, 'files');
  const reportMdPath = join(reportDir, 'bao-cao.md');
  const detailCsvPath = join(reportDir, 'chi-tiet.csv');
  const journalPath = options.apply ? join(reportDir, 'nhat-ky.jsonl') : undefined;
  const journal = journalPath ? new JournalWriter(journalPath) : null;

  if (options.apply) {
    await mkdir(toFsPath(quarantineFilesDir), { recursive: true });
  }

  // Requirement 9: Clean leftover .ctn-partial temp directories from interrupted prior runs
  const cleanedLeftoverPartials = await handleLeftoverPartialDirs(rootAbs, options.apply);

  const csvRows: CsvDetailRow[] = [];
  const zipOutcomes: ZipOutcomeSummary[] = [];
  const guessedZipEncodings: GuessedZipEncodingInfo[] = [];
  const manualReviewItems: ManualReviewItem[] = [];
  const quarantinedItems: QuarantinedItemInfo[] = [];
  const pathIssues: PathIssueInfo[] = [];
  const reservedExtractTargets = new Set<string>();

  for (const partialRel of cleanedLeftoverPartials) {
    csvRows.push({
      loai: 'thu_muc_tam_do_dang',
      duong_dan: partialRel,
      kich_thuoc: '',
      hanh_dong: options.apply ? 'da_don_tam' : 'se_don_tam',
      ghi_chu: 'Thư mục tạm .ctn-partial của lần chạy bị ngắt trước đó',
    });
  }

  async function moveIntoQuarantine(
    fileAbs: string,
    relPosix: string,
    sizeBytes: number,
    category: 'executable' | 'junk' | 'zip_original',
    reason: string,
  ): Promise<string> {
    const desiredDest = join(quarantineFilesDir, ...relPosix.split('/'));
    const actualDest = options.apply ? findNonCollidingFileDest(desiredDest) : desiredDest;
    const quarantineRel = relative(quarantineRunDir, actualDest).split(sep).join('/');

    if (options.apply && journal) {
      const seq = journal.nextSeq();
      journal.writeQuarantineIntent(seq, fileAbs, actualDest, sizeBytes);
      await safeMoveFile(fileAbs, actualDest);
      journal.writeQuarantineDone(seq, fileAbs, actualDest, sizeBytes);
    }

    quarantinedItems.push({
      category,
      relPath: relPosix,
      quarantineRelPath: quarantineRel,
      sizeBytes,
      reason,
    });

    csvRows.push({
      loai:
        category === 'executable' ? 'thuc_thi' : category === 'junk' ? 'rac_he_thong' : 'zip_goc',
      duong_dan: relPosix,
      kich_thuoc: sizeBytes,
      hanh_dong: options.apply ? 'da_cach_ly' : 'se_cach_ly',
      ghi_chu: reason,
    });

    return actualDest;
  }

  // Step 1: Traverse existing tree (snapshot entries per directory so newly extracted folders
  // aren't double-processed as raw dirs during the first pass; we inventory post-run right after!)
  const initialFiles: Array<{
    absPath: string;
    relPosix: string;
    name: string;
    sizeBytes: number;
  }> = [];

  async function collectInitialTree(currentDir: string): Promise<void> {
    const entries = await readdir(toFsPath(currentDir), { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    for (const entry of entries) {
      const fullAbs = join(currentDir, entry.name);
      const relPosix = relative(rootAbs, fullAbs).split(sep).join('/');

      if (entry.isDirectory()) {
        if (!options.apply && entry.name.toLowerCase().endsWith('.ctn-partial')) {
          continue;
        }
        checkSegmentAndPathIssues(fullAbs, relPosix, entry.name, 0, true, pathIssues, csvRows);
        await collectInitialTree(fullAbs);
      } else if (entry.isFile()) {
        const info = await stat(toFsPath(fullAbs));
        initialFiles.push({
          absPath: fullAbs,
          relPosix,
          name: entry.name,
          sizeBytes: info.size,
        });
      }
    }
  }

  await collectInitialTree(rootAbs);

  // Track dry-run virtual files & quarantined paths so dry-run stats and empty-folder checks are exact
  const quarantinedRelSet = new Set<string>();
  const dryRunVirtualFiles: ActiveFileInfo[] = [];
  const dryRunNonEmptyDirs = new Set<string>();

  for (const file of initialFiles) {
    // 1. System junk & Office lock files (~$*)
    if (isIgnoredFile(file.name) || isOfficeLockFile(file.name)) {
      const reason = isOfficeLockFile(file.name)
        ? 'File khóa tạm của Office (~$*)'
        : 'File rác hệ thống (isIgnoredFile)';
      await moveIntoQuarantine(file.absPath, file.relPosix, file.sizeBytes, 'junk', reason);
      quarantinedRelSet.add(file.relPosix);
      continue;
    }

    // 2. Executable files (.exe, .bat, .msi...)
    if (isExecutableFileName(file.name)) {
      const ext = basename(file.name).split('.').pop()?.toLowerCase() ?? '';
      await moveIntoQuarantine(
        file.absPath,
        file.relPosix,
        file.sizeBytes,
        'executable',
        `File thực thi (.${ext})`,
      );
      quarantinedRelSet.add(file.relPosix);
      continue;
    }

    // 3. Manual archive formats (.rar, .7z) -> Manual Review (Item 1 upgrade)
    if (isManualArchiveFileName(file.name)) {
      const ext = basename(file.name).split('.').pop()?.toLowerCase() ?? '';
      const reason = `File nén .${ext} (Drive không tìm được file bên trong — nên giải nén tay bằng WinRAR/7-Zip)`;
      manualReviewItems.push({
        relPath: file.relPosix,
        sizeBytes: file.sizeBytes,
        reason,
      });
      csvRows.push({
        loai: `nen_${ext}`,
        duong_dan: file.relPosix,
        kich_thuoc: file.sizeBytes,
        hanh_dong: 'can_xem_tay',
        ghi_chu: reason,
      });
      continue;
    }

    // 4. ZIP archives (.zip)
    if (isZipFileName(file.name)) {
      const targetExtractDirAbs = findExtractTargetDir(file.absPath, reservedExtractTargets);
      const reserveKey =
        process.platform === 'win32' ? targetExtractDirAbs.toLowerCase() : targetExtractDirAbs;
      reservedExtractTargets.add(reserveKey);

      const targetRelDir = relative(rootAbs, targetExtractDirAbs).split(sep).join('/');
      const desiredZipQuarantine = join(quarantineFilesDir, ...file.relPosix.split('/'));
      const actualZipQuarantine = options.apply
        ? findNonCollidingFileDest(desiredZipQuarantine)
        : desiredZipQuarantine;

      let zipSeq = 0;
      const zipRes = await inspectOrExtractZip({
        zipAbsPath: file.absPath,
        targetExtractDirAbs,
        apply: options.apply,
        onBeforeExtract: () => {
          if (journal) {
            zipSeq = journal.nextSeq();
            journal.writeExtractZipIntent(
              zipSeq,
              file.absPath,
              actualZipQuarantine,
              file.sizeBytes,
              targetExtractDirAbs,
            );
          }
        },
      });

      if (zipRes.status === 'manual_review') {
        reservedExtractTargets.delete(reserveKey);
        const reason = zipRes.manualReviewReason ?? 'ZIP cần kiểm tra thủ công';
        manualReviewItems.push({
          relPath: file.relPosix,
          sizeBytes: file.sizeBytes,
          reason,
        });
        csvRows.push({
          loai: 'zip_can_xem_tay',
          duong_dan: file.relPosix,
          kich_thuoc: file.sizeBytes,
          hanh_dong: 'can_xem_tay',
          ghi_chu: reason,
        });
        continue;
      }

      // Record skipped entries inside the ZIP (zip-slip, .exe inside zip, junk inside zip)
      let zipSlipCount = 0;
      let skippedInsideCount = 0;
      for (const skipped of zipRes.skippedEntries) {
        if (skipped.kind === 'zip_slip') {
          zipSlipCount++;
        } else {
          skippedInsideCount++;
        }
        csvRows.push({
          loai: skipped.kind,
          duong_dan: `${file.relPosix} :: ${skipped.entryName}`,
          kich_thuoc: skipped.sizeBytes,
          hanh_dong: 'bo_qua_trong_zip',
          ghi_chu: skipped.note,
        });
      }

      if (zipRes.guessedEncoding) {
        guessedZipEncodings.push({
          zipRelPath: file.relPosix,
          encoding: zipRes.guessedEncoding,
          sampleDecodedNames: zipRes.decodedSamples,
        });
      }

      if (options.apply && journal) {
        await safeMoveFile(file.absPath, actualZipQuarantine);
        journal.writeExtractZipDone(
          zipSeq,
          file.absPath,
          actualZipQuarantine,
          file.sizeBytes,
          targetExtractDirAbs,
          zipRes.extractedFiles,
        );

        const quarantineRel = relative(quarantineRunDir, actualZipQuarantine).split(sep).join('/');
        quarantinedItems.push({
          category: 'zip_original',
          relPath: file.relPosix,
          quarantineRelPath: quarantineRel,
          sizeBytes: file.sizeBytes,
          reason: `ZIP gốc đã giải nén sang "${targetRelDir}"`,
        });
      } else {
        quarantinedRelSet.add(file.relPosix);
        dryRunNonEmptyDirs.add(targetRelDir);
        quarantinedItems.push({
          category: 'zip_original',
          relPath: file.relPosix,
          quarantineRelPath: `files/${file.relPosix}`,
          sizeBytes: file.sizeBytes,
          reason: `ZIP gốc sẽ chuyển sang cách ly sau khi giải nén vào "${targetRelDir}"`,
        });
        for (const sampleName of zipRes.decodedSamples.slice(0, 1)) {
          void sampleName;
        }
        dryRunVirtualFiles.push({
          absPath: targetExtractDirAbs,
          relPath: targetRelDir,
          name: basename(targetExtractDirAbs),
          kind: 'other',
          sizeBytes: zipRes.cleanTotalBytes,
          virtualFromDryRunZip: true,
        });
      }

      zipOutcomes.push({
        zipRelPath: file.relPosix,
        zipSizeBytes: file.sizeBytes,
        targetRelDir,
        extractedFileCount: zipRes.cleanFileCount,
        extractedTotalBytes: zipRes.cleanTotalBytes,
        skippedInsideCount,
        zipSlipBlockedCount: zipSlipCount,
        guessedEncoding: zipRes.guessedEncoding,
        decodedSamples: zipRes.decodedSamples,
      });

      csvRows.push({
        loai: 'zip',
        duong_dan: file.relPosix,
        kich_thuoc: file.sizeBytes,
        hanh_dong: options.apply ? 'da_giai_nen' : 'se_giai_nen',
        ghi_chu: `Đích: ${targetRelDir} (${zipRes.cleanFileCount} file)${zipRes.guessedEncoding ? ` | Đoán mã: ${zipRes.guessedEncoding}` : ''}`,
      });
    }
  }

  // Step 2: Inventory final active files, path issues on remaining/extracted files, and empty folders
  const activeFiles: ActiveFileInfo[] = [];
  const emptyDirs: string[] = [];

  async function walkFinalTree(currentDir: string): Promise<boolean> {
    const entries = await readdir(toFsPath(currentDir), { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));

    let hasRemainingContent = false;

    for (const entry of entries) {
      const fullAbs = join(currentDir, entry.name);
      const relPosix = relative(rootAbs, fullAbs).split(sep).join('/');

      if (entry.isDirectory()) {
        if (!options.apply && entry.name.toLowerCase().endsWith('.ctn-partial')) {
          continue;
        }
        const childHasContent = await walkFinalTree(fullAbs);
        if (childHasContent) {
          hasRemainingContent = true;
        } else {
          emptyDirs.push(relPosix);
          csvRows.push({
            loai: 'thu_muc_rong',
            duong_dan: relPosix,
            kich_thuoc: '',
            hanh_dong: 'chi_bao_cao',
            ghi_chu: 'Thư mục rỗng (giữ nguyên, không xóa)',
          });
        }
      } else if (entry.isFile()) {
        if (!options.apply && quarantinedRelSet.has(relPosix)) {
          // In dry-run, this file would be quarantined, so don't count it as remaining content
          continue;
        }
        hasRemainingContent = true;
        const info = await stat(toFsPath(fullAbs));
        checkSegmentAndPathIssues(
          fullAbs,
          relPosix,
          entry.name,
          info.size,
          false,
          pathIssues,
          csvRows,
        );
        activeFiles.push({
          absPath: fullAbs,
          relPath: relPosix,
          name: entry.name,
          kind: kindFromName(entry.name),
          sizeBytes: info.size,
        });
      }
    }

    // In dry-run, if a ZIP inside currentDir will extract into currentDir, currentDir won't be empty
    const currentRel =
      currentDir === rootAbs ? '' : relative(rootAbs, currentDir).split(sep).join('/');
    if (!hasRemainingContent && !options.apply) {
      for (const nonEmpty of dryRunNonEmptyDirs) {
        if (!currentRel || nonEmpty.startsWith(`${currentRel}/`)) {
          hasRemainingContent = true;
          break;
        }
      }
    }

    return hasRemainingContent;
  }

  await walkFinalTree(rootAbs);

  // Step 3: Aggregate counts & bytes by FileKind
  const byKind: Record<FileKind, { count: number; bytes: number }> = {
    audio: { count: 0, bytes: 0 },
    video: { count: 0, bytes: 0 },
    image: { count: 0, bytes: 0 },
    pdf: { count: 0, bytes: 0 },
    doc: { count: 0, bytes: 0 },
    other: { count: 0, bytes: 0 },
  };
  let totalActiveFiles = 0;
  let totalActiveBytes = 0;

  for (const f of activeFiles) {
    totalActiveFiles += 1;
    totalActiveBytes += f.sizeBytes;
    byKind[f.kind].count += 1;
    byKind[f.kind].bytes += f.sizeBytes;
  }

  // In dry-run, add projected file count & bytes from ZIPs that will be extracted
  if (!options.apply) {
    for (const z of zipOutcomes) {
      totalActiveFiles += z.extractedFileCount;
      totalActiveBytes += z.extractedTotalBytes;
      byKind.other.count += z.extractedFileCount;
      byKind.other.bytes += z.extractedTotalBytes;
    }
  }

  // Step 4: Streaming MD5 Duplicate Detection (unless --no-hash)
  const duplicateGroups = options.noHash
    ? []
    : await findDuplicateGroupsByStreamingMd5(activeFiles);
  for (const [idx, group] of duplicateGroups.entries()) {
    for (const p of group.relPaths) {
      csvRows.push({
        loai: 'trung_lap_md5',
        duong_dan: p,
        kich_thuoc: group.sizeBytes,
        hanh_dong: 'chi_bao_cao',
        ghi_chu: `Nhóm trùng #${idx + 1} (MD5: ${group.md5}, ${group.relPaths.length} bản)`,
      });
    }
  }

  const elapsedMs = Date.now() - startMs;

  const result: PrepareRunResult = {
    apply: options.apply,
    noHash: options.noHash,
    rootDir: rootAbs,
    quarantineRunDir,
    reportDir,
    reportMdPath,
    detailCsvPath,
    journalPath,
    elapsedMs,
    cleanedLeftoverPartials,
    totalActiveFiles,
    totalActiveBytes,
    byKind,
    zipOutcomes,
    guessedZipEncodings,
    manualReviewItems,
    quarantinedItems,
    duplicateGroups,
    pathIssues,
    emptyDirs,
    csvRows,
  };

  await writeReportFiles(result);
  return result;
}
