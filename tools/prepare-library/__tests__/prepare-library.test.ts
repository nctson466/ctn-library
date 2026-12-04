import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { mkdir, readdir, stat, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, relative, resolve, sep } from 'node:path';
import { crc32 } from 'node:zlib';
import { zipSync } from 'fflate';
import { afterEach, describe, expect, it } from 'vitest';
import { executeUndo } from '../src/journal';
import { runPrepareLibrary } from '../src/scanner';
import { safeMoveFile, toFsPath, validateSafeDirectories } from '../src/win-fs';
import { encodeVietnameseToCp1258 } from '../src/zip-encoding';

interface RawStoreZipEntry {
  rawName: Buffer;
  data: Buffer;
  gpFlag?: number;
  overrideCrc32?: number;
}

/**
 * Builds a standards-compliant PKZIP archive (Stored method = 0) with full control over
 * raw filename bytes (e.g. cp1258 without Bit 11), encryption bit flags, and CRC32 values.
 */
function buildRawStoreZip(entries: readonly RawStoreZipEntry[]): Buffer {
  const localParts: Buffer[] = [];
  const centralParts: Buffer[] = [];
  let localOffset = 0;

  for (const item of entries) {
    const gpFlag = item.gpFlag ?? 0;
    const computedCrc = (item.overrideCrc32 ?? crc32(item.data)) >>> 0;
    const size = item.data.length;
    const nameLen = item.rawName.length;

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0); // Local file header signature
    localHeader.writeUInt16LE(20, 4); // Version needed
    localHeader.writeUInt16LE(gpFlag, 6);
    localHeader.writeUInt16LE(0, 8); // Compression method 0 (stored)
    localHeader.writeUInt16LE(0, 10); // Mod time
    localHeader.writeUInt16LE(0x5821, 12); // Mod date
    localHeader.writeUInt32LE(computedCrc, 14);
    localHeader.writeUInt32LE(size, 18);
    localHeader.writeUInt32LE(size, 22);
    localHeader.writeUInt16LE(nameLen, 26);
    localHeader.writeUInt16LE(0, 28); // Extra len

    localParts.push(localHeader, item.rawName, item.data);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0); // Central directory header signature
    centralHeader.writeUInt16LE(20, 4); // Version made by
    centralHeader.writeUInt16LE(20, 6); // Version needed
    centralHeader.writeUInt16LE(gpFlag, 8);
    centralHeader.writeUInt16LE(0, 10); // Method 0
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0x5821, 14);
    centralHeader.writeUInt32LE(computedCrc, 16);
    centralHeader.writeUInt32LE(size, 20);
    centralHeader.writeUInt32LE(size, 24);
    centralHeader.writeUInt16LE(nameLen, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(localOffset, 42);

    centralParts.push(centralHeader, item.rawName);
    localOffset += 30 + nameLen + size;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(localOffset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

async function snapshotTreeWithMd5(baseDir: string): Promise<Record<string, string>> {
  const snapshot: Record<string, string> = {};

  async function walk(cur: string): Promise<void> {
    const entries = await readdir(cur, { withFileTypes: true });
    entries.sort((a, b) => a.name.localeCompare(b.name));
    if (entries.length === 0 && cur !== baseDir) {
      const relDir = relative(baseDir, cur).split(sep).join('/');
      snapshot[`DIR:${relDir}`] = 'EMPTY_DIR';
      return;
    }
    for (const entry of entries) {
      const full = join(cur, entry.name);
      const rel = relative(baseDir, full).split(sep).join('/');
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const content = readFileSync(full);
        const md5 = createHash('md5').update(content).digest('hex');
        snapshot[`FILE:${rel}`] = `${content.length}:${md5}`;
      }
    }
  }

  await walk(baseDir);
  return snapshot;
}

describe('prepare-library (Brief J)', () => {
  const tempDirs: string[] = [];

  function makeTempSandbox(): { sandbox: string; rootDir: string; quarantineDir: string } {
    const sandbox = mkdtempSync(join(tmpdir(), 'ctn-brief-j-'));
    tempDirs.push(sandbox);
    return {
      sandbox,
      rootDir: join(sandbox, 'CTN'),
      quarantineDir: join(sandbox, 'CTN-cach-ly'),
    };
  }

  afterEach(() => {
    while (tempDirs.length > 0) {
      const dir = tempDirs.pop()!;
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it('rejects execution immediately when quarantine or report-dir is inside root (Windows & POSIX)', () => {
    expect(() => validateSafeDirectories('D:\\CTN', 'd:\\ctn\\cach-ly', 'D:\\out', true)).toThrow(
      /KHÔNG ĐƯỢC trùng hoặc nằm bên trong/,
    );
    expect(() => validateSafeDirectories('D:\\CTN', 'D:\\CTN', 'D:\\out', true)).toThrow(
      /KHÔNG ĐƯỢC trùng hoặc nằm bên trong/,
    );
    expect(() =>
      validateSafeDirectories('/tmp/ctn', '/tmp/quarantine', '/tmp/ctn/reports', false),
    ).toThrow(/KHÔNG ĐƯỢC trùng hoặc nằm bên trong/);

    expect(toFsPath('D:\\' + 'a'.repeat(250), 'win32').startsWith('\\\\?\\')).toBe(true);
  });

  it('dry-run leaves root directory tree 100% untouched while generating bao-cao.md and UTF-8 BOM chi-tiet.csv', async () => {
    const { rootDir, quarantineDir } = makeTempSandbox();
    await mkdir(join(rootDir, '01. Nhạc'), { recursive: true });
    await mkdir(join(rootDir, 'Thư mục rỗng'), { recursive: true });

    await writeFile(join(rootDir, '01. Nhạc', 'Chuong.mp3'), Buffer.from('mp3-audio-bytes'));
    await writeFile(join(rootDir, '01. Nhạc', 'Thumbs.db'), Buffer.from('junk'));
    await writeFile(join(rootDir, '01. Nhạc', '~$Kinh.docx'), Buffer.from('office-lock'));
    await writeFile(join(rootDir, 'setup.exe'), Buffer.from('binary-exe'));

    const zipBytes = zipSync({
      'Bai 1.pdf': new TextEncoder().encode('noi dung pdf 1'),
    });
    await writeFile(join(rootDir, '01. Nhạc', 'Tai-lieu.zip'), zipBytes);

    const beforeSnapshot = await snapshotTreeWithMd5(rootDir);

    const res = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: false,
      noHash: false,
    });

    const afterSnapshot = await snapshotTreeWithMd5(rootDir);
    expect(afterSnapshot).toEqual(beforeSnapshot);
    expect(existsSync(res.reportMdPath)).toBe(true);
    expect(existsSync(res.detailCsvPath)).toBe(true);
    expect(res.journalPath).toBeUndefined();

    const csvBuf = readFileSync(res.detailCsvPath);
    // Verify UTF-8 BOM (EF BB BF)
    expect(csvBuf[0]).toBe(0xef);
    expect(csvBuf[1]).toBe(0xbb);
    expect(csvBuf[2]).toBe(0xbf);

    const mdContent = readFileSync(res.reportMdPath, 'utf8');
    expect(mdContent).toContain('CHẠY THỬ (dry-run)');
    expect(res.zipOutcomes).toHaveLength(1);
    expect(res.quarantinedItems).toHaveLength(4); // Thumbs.db, ~$Kinh.docx, setup.exe, Tai-lieu.zip
    expect(res.emptyDirs).toEqual(['Thư mục rỗng']);
  });

  it('apply extracts valid ZIPs, decodes cp1258 Vietnamese names, skips exe/junk inside ZIP, quarantines originals, is idempotent on 2nd run, and --undo restores exact tree + MD5', async () => {
    const { rootDir, quarantineDir } = makeTempSandbox();
    await mkdir(join(rootDir, '04. Đạo lý hay'), { recursive: true });

    await writeFile(
      join(rootDir, '04. Đạo lý hay', 'Kinh Hòa Bình.pdf'),
      Buffer.from('pdf-goc-khong-trung'),
    );
    await writeFile(join(rootDir, '04. Đạo lý hay', 'desktop.ini'), Buffer.from('ini-junk'));
    await writeFile(join(rootDir, 'autorun.bat'), Buffer.from('@echo off'));

    // Build a non-UTF8-flagged (gpFlag = 0) ZIP with cp1258 Vietnamese entry names + internal junk/exe
    const vnEntryName = '01. Đạo lý hay/Bài giảng mùa Vu Lan - Đêm Tri Ân.pdf';
    const cp1258Bytes = encodeVietnameseToCp1258(vnEntryName);
    const cp1258Zip = buildRawStoreZip([
      {
        rawName: cp1258Bytes,
        data: Buffer.from('noi-dung-bai-giang-vu-lan'),
        gpFlag: 0, // Bit 11 OFF -> forces encoding detection
      },
      {
        rawName: Buffer.from('01. Đạo lý hay/Thumbs.db', 'utf8'),
        data: Buffer.from('junk-inside-zip'),
        gpFlag: 0x0800,
      },
      {
        rawName: Buffer.from('01. Đạo lý hay/virus.exe', 'utf8'),
        data: Buffer.from('exe-inside-zip'),
        gpFlag: 0x0800,
      },
    ]);
    await writeFile(join(rootDir, '04. Đạo lý hay', 'Bai-Giang-Vu-Lan.ZIP'), cp1258Zip);

    const initialSnapshot = await snapshotTreeWithMd5(rootDir);

    // 1. Run --apply
    const applyRes = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: true,
      noHash: false,
    });

    expect(applyRes.zipOutcomes).toHaveLength(1);
    expect(applyRes.guessedZipEncodings).toHaveLength(1);
    expect(applyRes.guessedZipEncodings[0]?.encoding).toBe('cp1258');
    expect(applyRes.zipOutcomes[0]?.skippedInsideCount).toBe(2); // Thumbs.db + virus.exe skipped

    // Verify extracted NFC Vietnamese filename exists and junk/exe inside ZIP were NOT extracted
    const extractedPdfPath = join(
      rootDir,
      '04. Đạo lý hay',
      'Bai-Giang-Vu-Lan',
      '01. Đạo lý hay',
      'Bài giảng mùa Vu Lan - Đêm Tri Ân.pdf',
    );
    expect(existsSync(extractedPdfPath)).toBe(true);
    expect(readFileSync(extractedPdfPath, 'utf8')).toBe('noi-dung-bai-giang-vu-lan');
    expect(
      existsSync(
        join(rootDir, '04. Đạo lý hay', 'Bai-Giang-Vu-Lan', '01. Đạo lý hay', 'virus.exe'),
      ),
    ).toBe(false);

    // Original ZIP, desktop.ini, and autorun.bat moved into quarantine preserving relative paths
    expect(existsSync(join(rootDir, '04. Đạo lý hay', 'Bai-Giang-Vu-Lan.ZIP'))).toBe(false);
    expect(
      existsSync(
        join(applyRes.quarantineRunDir, 'files', '04. Đạo lý hay', 'Bai-Giang-Vu-Lan.ZIP'),
      ),
    ).toBe(true);
    expect(
      existsSync(join(applyRes.quarantineRunDir, 'files', '04. Đạo lý hay', 'desktop.ini')),
    ).toBe(true);
    expect(existsSync(join(applyRes.quarantineRunDir, 'files', 'autorun.bat'))).toBe(true);

    const afterApplySnapshot = await snapshotTreeWithMd5(rootDir);

    // 2. Run --apply a SECOND time -> idempotent no-op!
    const secondApply = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: true,
      noHash: false,
    });
    expect(secondApply.zipOutcomes).toHaveLength(0);
    expect(secondApply.quarantinedItems).toHaveLength(0);
    expect(await snapshotTreeWithMd5(rootDir)).toEqual(afterApplySnapshot);

    // 3. Run --undo on the first run's journal -> restores exact initial tree + MD5!
    expect(applyRes.journalPath).toBeDefined();
    const undoRes = await executeUndo(applyRes.journalPath!);
    expect(undoRes.skippedWarnings).toEqual([]);
    expect(undoRes.removedExtractedDirs).toBe(1);
    expect(undoRes.restoredFiles).toBe(3); // desktop.ini, autorun.bat, Bai-Giang-Vu-Lan.ZIP

    const restoredSnapshot = await snapshotTreeWithMd5(rootDir);
    expect(restoredSnapshot).toEqual(initialSnapshot);
  });

  it('never overwrites existing folders on name collision ((giai nen), (giai nen 2)) and protects user-modified extracted folders on --undo', async () => {
    const { rootDir, quarantineDir } = makeTempSandbox();
    await mkdir(join(rootDir, 'Album'), { recursive: true });
    await writeFile(join(rootDir, 'Album', 'existing.jpg'), Buffer.from('keep-me-1'));
    await mkdir(join(rootDir, 'Album (giai nen)'), { recursive: true });
    await writeFile(join(rootDir, 'Album (giai nen)', 'existing2.jpg'), Buffer.from('keep-me-2'));

    await writeFile(
      join(rootDir, 'Album.zip'),
      zipSync({ 'new-photo.jpg': new TextEncoder().encode('from-zip') }),
    );

    const res = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: true,
      noHash: true,
    });

    expect(res.zipOutcomes[0]?.targetRelDir).toBe('Album (giai nen 2)');
    expect(readFileSync(join(rootDir, 'Album', 'existing.jpg'), 'utf8')).toBe('keep-me-1');
    expect(readFileSync(join(rootDir, 'Album (giai nen)', 'existing2.jpg'), 'utf8')).toBe(
      'keep-me-2',
    );
    expect(readFileSync(join(rootDir, 'Album (giai nen 2)', 'new-photo.jpg'), 'utf8')).toBe(
      'from-zip',
    );

    // User adds a new note inside the extracted folder -> --undo must NOT delete the folder!
    await writeFile(
      join(rootDir, 'Album (giai nen 2)', 'user-added.txt'),
      Buffer.from('important'),
    );
    const undoRes = await executeUndo(res.journalPath!);
    expect(undoRes.removedExtractedDirs).toBe(0);
    expect(undoRes.skippedWarnings.length).toBeGreaterThan(0);
    expect(existsSync(join(rootDir, 'Album (giai nen 2)', 'user-added.txt'))).toBe(true);
    expect(existsSync(join(rootDir, 'Album.zip'))).toBe(true);
  });

  it('blocks zip-slip entries and classifies corrupted, password-protected, nested ZIPs, and .rar/.7z into Manual Review', async () => {
    const { sandbox, rootDir, quarantineDir } = makeTempSandbox();
    await mkdir(rootDir, { recursive: true });

    // 1. Zip-slip archive containing ../escape.txt, /abs.txt, C:\win.txt, plus 1 safe file
    const slipZip = buildRawStoreZip([
      { rawName: Buffer.from('../escape.txt'), data: Buffer.from('evil1'), gpFlag: 0x0800 },
      { rawName: Buffer.from('/etc/passwd'), data: Buffer.from('evil2'), gpFlag: 0x0800 },
      { rawName: Buffer.from('C:\\evil.txt'), data: Buffer.from('evil3'), gpFlag: 0x0800 },
      { rawName: Buffer.from('safe/clean.txt'), data: Buffer.from('good'), gpFlag: 0x0800 },
    ]);
    await writeFile(join(rootDir, 'SlipTest.zip'), slipZip);

    // 2. Password-flagged ZIP (Bit 0 = 0x1)
    const encryptedZip = buildRawStoreZip([
      { rawName: Buffer.from('secret.pdf'), data: Buffer.from('cipher'), gpFlag: 0x0001 },
    ]);
    await writeFile(join(rootDir, 'Co-Mat-Khau.zip'), encryptedZip);

    // 3. Corrupted CRC32 ZIP
    const badCrcZip = buildRawStoreZip([
      {
        rawName: Buffer.from('corrupt.pdf'),
        data: Buffer.from('actual-bytes'),
        gpFlag: 0x0800,
        overrideCrc32: 0x12345678,
      },
    ]);
    await writeFile(join(rootDir, 'Loi-CRC.zip'), badCrcZip);

    // 4. Truncated / invalid ZIP bytes
    await writeFile(join(rootDir, 'Hong-Header.zip'), Buffer.from('not-a-valid-zip-file'));

    // 5. Nested ZIP inside ZIP
    const innerZip = zipSync({ 'inner.txt': new TextEncoder().encode('hi') });
    const outerZip = zipSync({ 'nested/inner.zip': innerZip });
    await writeFile(join(rootDir, 'Long-Nhau.zip'), outerZip);

    // 6. .rar and .7z archives
    await writeFile(join(rootDir, 'Bo-Anh-Cu.rar'), Buffer.from('Rar!mock'));
    await writeFile(join(rootDir, 'Nhac-Lossless.7z'), Buffer.from('7zmock'));

    const res = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: true,
      noHash: true,
    });

    // SlipTest extracted ONLY safe/clean.txt and blocked all 3 traversal entries
    expect(existsSync(join(sandbox, 'escape.txt'))).toBe(false);
    expect(existsSync(join(rootDir, 'SlipTest', 'safe', 'clean.txt'))).toBe(true);
    expect(res.zipOutcomes).toHaveLength(1);
    expect(res.zipOutcomes[0]?.zipSlipBlockedCount).toBe(3);

    // All 6 problematic archives stayed untouched in rootDir and appeared in Manual Review!
    const manualPaths = res.manualReviewItems.map((m) => m.relPath).sort();
    expect(manualPaths).toEqual([
      'Bo-Anh-Cu.rar',
      'Co-Mat-Khau.zip',
      'Hong-Header.zip',
      'Loi-CRC.zip',
      'Long-Nhau.zip',
      'Nhac-Lossless.7z',
    ]);
    for (const p of manualPaths) {
      expect(existsSync(join(rootDir, p))).toBe(true);
    }
    // Temporary .ctn-partial from failed Loi-CRC.zip extraction must have been cleaned up
    expect(existsSync(join(rootDir, 'Loi-CRC.ctn-partial'))).toBe(false);
  });

  it('recovers from interrupted .ctn-partial directories, audits duplicates/NFD/0-byte/long-path, and supports EXDEV cross-drive fallback', async () => {
    const { sandbox, rootDir, quarantineDir } = makeTempSandbox();
    await mkdir(join(rootDir, 'BaiGiang.ctn-partial'), { recursive: true });
    await writeFile(join(rootDir, 'BaiGiang.ctn-partial', 'half.pdf'), Buffer.from('partial'));
    await writeFile(
      join(rootDir, 'BaiGiang.zip'),
      zipSync({ 'full.pdf': new TextEncoder().encode('complete-pdf') }),
    );

    // Duplicate pair + 0-byte file + NFD filename + long path > 240 chars
    const dupContent = Buffer.from('identical-chant-mp3-content');
    await writeFile(join(rootDir, 'Chant-A.mp3'), dupContent);
    await writeFile(join(rootDir, 'Chant-B.mp3'), dupContent);
    await writeFile(join(rootDir, 'Rong.txt'), Buffer.alloc(0));
    await writeFile(join(rootDir, 'Đạo lý.txt'.normalize('NFD')), Buffer.from('nfd-check'));

    const deepFolder = join(rootDir, 'a'.repeat(120), 'b'.repeat(120));
    await mkdir(deepFolder, { recursive: true });
    await writeFile(join(deepFolder, 'long-file.pdf'), Buffer.from('long-path-content'));

    const res = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: true,
      noHash: false,
    });

    expect(res.cleanedLeftoverPartials).toEqual(['BaiGiang.ctn-partial']);
    expect(existsSync(join(rootDir, 'BaiGiang.ctn-partial'))).toBe(false);
    expect(readFileSync(join(rootDir, 'BaiGiang', 'full.pdf'), 'utf8')).toBe('complete-pdf');

    expect(res.duplicateGroups).toHaveLength(1);
    expect(res.duplicateGroups[0]?.relPaths).toEqual(['Chant-A.mp3', 'Chant-B.mp3']);

    const issueTypes = new Set(res.pathIssues.map((p) => p.issueType));
    expect(issueTypes.has('zero_byte')).toBe(true);
    expect(issueTypes.has('non_nfc')).toBe(true);
    expect(issueTypes.has('long_path')).toBe(true);

    // Test EXDEV cross-drive move fallback explicitly
    const srcExdev = join(sandbox, 'exdev-src.bin');
    const dstExdev = join(sandbox, 'exdev-sub', 'exdev-dst.bin');
    await writeFile(srcExdev, Buffer.from('cross-drive-payload'));
    await safeMoveFile(srcExdev, dstExdev, async () => {
      const err = new Error('Cross-device link') as NodeJS.ErrnoException;
      err.code = 'EXDEV';
      throw err;
    });
    expect(existsSync(srcExdev)).toBe(false);
    expect(readFileSync(dstExdev, 'utf8')).toBe('cross-drive-payload');
    expect((await stat(dstExdev)).size).toBe(19);
  });

  it('completes dry-run on 5,000 small files + 20 ZIP archives in under 60 seconds and runs via CLI launcher', async () => {
    const { rootDir, quarantineDir } = makeTempSandbox();
    const NUM_DIRS = 25;
    const FILES_PER_DIR = 200; // 25 * 200 = 5,000 files

    for (let d = 0; d < NUM_DIRS; d++) {
      const subDir = join(rootDir, `Thu-muc-${String(d + 1).padStart(2, '0')}`);
      await mkdir(subDir, { recursive: true });
      const writes: Promise<void>[] = [];
      for (let f = 0; f < FILES_PER_DIR; f++) {
        const idx = d * FILES_PER_DIR + f;
        // Include ~100 duplicate pairs + mostly unique sizes
        const payload =
          idx < 200 ? `shared-content-${idx % 100}` : `unique-file-${idx}-${'x'.repeat(idx % 37)}`;
        writes.push(writeFile(join(subDir, `Bai-${idx}.mp3`), payload));
      }
      await Promise.all(writes);
    }

    const sampleZip = zipSync({
      '01. Kinh.pdf': new TextEncoder().encode('kinh-data-12345'),
      '02. Nhac.mp3': new TextEncoder().encode('nhac-data-67890'),
    });
    for (let z = 0; z < 20; z++) {
      await writeFile(join(rootDir, `Goi-tai-lieu-${z + 1}.zip`), sampleZip);
    }

    const t0 = performance.now();
    const res = await runPrepareLibrary({
      rootDir,
      quarantineDir,
      apply: false,
      noHash: false,
    });
    const elapsedSec = (performance.now() - t0) / 1000;

    console.info(
      `[bench-prepare-library] 5,000 files + 20 ZIPs dry-run completed in ${elapsedSec.toFixed(2)}s`,
    );

    expect(elapsedSec).toBeLessThan(60);
    expect(res.zipOutcomes).toHaveLength(20);
    expect(res.totalActiveFiles).toBe(5000 + 20 * 2);
    expect(res.duplicateGroups).toHaveLength(100);

    // Also verify end-to-end CLI launcher (`tools/prepare-library/run.mjs --help`)
    const repoRoot = resolve(__dirname, '../../..');
    const helpOut = execFileSync(
      process.execPath,
      [resolve(repoRoot, 'tools/prepare-library/run.mjs'), '--help'],
      { cwd: repoRoot, encoding: 'utf8' },
    );
    expect(helpOut).toContain('prepare-library');
  }, 60_000);
});
