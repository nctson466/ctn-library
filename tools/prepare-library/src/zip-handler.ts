import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, rename, rm } from 'node:fs/promises';
import { basename, dirname, extname, join, sep } from 'node:path';
import { crc32 } from 'node:zlib';
import * as yauzl from 'yauzl';
import { isIgnoredFile } from '../../../src/shared/files';
import type { ExtractedFileRecord } from './types';
import {
  isExecutableFileName,
  isManualArchiveFileName,
  isOfficeLockFile,
  isZipFileName,
  toFsPath,
} from './win-fs';
import { decodeZipEntryNames, validateZipEntryPath, type RawZipNameInput } from './zip-encoding';

export interface ZipSkippedEntryInfo {
  entryName: string;
  sizeBytes: number;
  kind: 'zip_slip' | 'executable_in_zip' | 'junk_in_zip';
  note: string;
}

export interface ZipProcessResult {
  status: 'extracted_or_ready' | 'manual_review';
  manualReviewReason?: string;
  guessedEncoding?: string;
  decodedSamples: string[];
  cleanFileCount: number;
  cleanTotalBytes: number;
  skippedEntries: ZipSkippedEntryInfo[];
  extractedFiles: ExtractedFileRecord[];
}

interface RawEntryWithMeta {
  entry: yauzl.Entry;
  rawInput: RawZipNameInput;
}

function resolveCollisionInsidePartial(partialRoot: string, relPosixPath: string): string {
  const parts = relPosixPath.split('/');
  const desiredAbs = join(partialRoot, ...parts);
  if (!existsSync(toFsPath(desiredAbs))) {
    return relPosixPath;
  }

  const dirPosix = parts.length > 1 ? parts.slice(0, -1).join('/') : '';
  const fileBase = parts[parts.length - 1]!;
  const ext = extname(fileBase);
  const stem = basename(fileBase, ext);

  let counter = 2;
  while (true) {
    const nextBase = `${stem} (${counter})${ext}`;
    const nextRel = dirPosix ? `${dirPosix}/${nextBase}` : nextBase;
    const nextAbs = join(partialRoot, ...nextRel.split('/'));
    if (!existsSync(toFsPath(nextAbs))) {
      return nextRel;
    }
    counter++;
  }
}

async function extractSingleEntryWithCrc(
  zipfile: yauzl.ZipFile,
  entry: yauzl.Entry,
  destAbsPath: string,
): Promise<number> {
  await mkdir(toFsPath(dirname(destAbsPath)), { recursive: true });
  const readStream = await zipfile.openReadStreamPromise(entry);

  return new Promise<number>((resolveWrite, rejectWrite) => {
    let runningCrc = 0;
    let bytesWritten = 0;
    const writeStream = createWriteStream(toFsPath(destAbsPath), { flags: 'wx' });

    const fail = (err: Error) => {
      readStream.destroy();
      writeStream.destroy();
      rejectWrite(err);
    };

    readStream.on('data', (chunk: Buffer) => {
      runningCrc = crc32(chunk, runningCrc);
      bytesWritten += chunk.length;
    });

    readStream.on('error', fail);
    writeStream.on('error', fail);

    writeStream.on('finish', () => {
      const actualCrc = runningCrc >>> 0;
      const expectedCrc = entry.crc32 >>> 0;
      if (bytesWritten !== entry.uncompressedSize) {
        rejectWrite(
          new Error(
            `Kích thước giải nén không khớp (${bytesWritten} !== ${entry.uncompressedSize})`,
          ),
        );
        return;
      }
      if (actualCrc !== expectedCrc) {
        rejectWrite(
          new Error(
            `Lỗi kiểm tra CRC32 (0x${actualCrc.toString(16)} !== 0x${expectedCrc.toString(16)})`,
          ),
        );
        return;
      }
      resolveWrite(bytesWritten);
    });

    readStream.pipe(writeStream);
  });
}

/**
 * Inspects a `.zip` file (and extracts atomically via `<targetDir>.ctn-partial` when `apply` is true).
 * - Rejects corrupted, password-protected, or nested-ZIP archives into `manual_review`.
 * - Decodes non-UTF8 Vietnamese entry names (cp1258 / cp437 / windows-1252 -> NFC).
 * - Blocks zip-slip entries and skips executable/system-junk entries inside the ZIP.
 * - Verifies CRC32 and uncompressed byte length on every extracted file before renaming `.ctn-partial`.
 */
export async function inspectOrExtractZip(params: {
  zipAbsPath: string;
  targetExtractDirAbs: string;
  apply: boolean;
  onBeforeExtract?: () => void;
}): Promise<ZipProcessResult> {
  let zipfile: yauzl.ZipFile;
  try {
    zipfile = await yauzl.openPromise(toFsPath(params.zipAbsPath), {
      lazyEntries: true,
      decodeStrings: false,
      autoClose: false,
      validateEntrySizes: true,
    });
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    return {
      status: 'manual_review',
      manualReviewReason: `ZIP hỏng hoặc sai định dạng (${msg})`,
      decodedSamples: [],
      cleanFileCount: 0,
      cleanTotalBytes: 0,
      skippedEntries: [],
      extractedFiles: [],
    };
  }

  try {
    const rawEntries: RawEntryWithMeta[] = [];
    try {
      for await (const entry of zipfile.eachEntry()) {
        if (entry.isEncrypted() || (entry.generalPurposeBitFlag & 0x1) !== 0) {
          return {
            status: 'manual_review',
            manualReviewReason: 'ZIP có đặt mật khẩu (encrypted)',
            decodedSamples: [],
            cleanFileCount: 0,
            cleanTotalBytes: 0,
            skippedEntries: [],
            extractedFiles: [],
          };
        }
        rawEntries.push({
          entry,
          rawInput: {
            rawBytes: Buffer.from(entry.fileNameRaw),
            generalPurposeBitFlag: entry.generalPurposeBitFlag,
          },
        });
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: 'manual_review',
        manualReviewReason: `ZIP lỗi danh mục bên trong (${msg})`,
        decodedSamples: [],
        cleanFileCount: 0,
        cleanTotalBytes: 0,
        skippedEntries: [],
        extractedFiles: [],
      };
    }

    const decoded = decodeZipEntryNames(rawEntries.map((r) => r.rawInput));
    const decodedSamples = decoded.decodedNames
      .filter((n) => !n.endsWith('/') && !n.endsWith('\\'))
      .slice(0, 8);

    // Check for nested archives (.zip / .rar / .7z inside .zip) -> Manual Review per Requirement 3
    for (const decodedName of decoded.decodedNames) {
      const trimmed = decodedName.replace(/[\\/]+$/, '');
      const entryBase = basename(trimmed.replace(/\\/g, '/'));
      if (isZipFileName(entryBase) || isManualArchiveFileName(entryBase)) {
        return {
          status: 'manual_review',
          manualReviewReason: `ZIP chứa file nén lồng bên trong (${entryBase})`,
          guessedEncoding: decoded.guessedEncoding,
          decodedSamples,
          cleanFileCount: 0,
          cleanTotalBytes: 0,
          skippedEntries: [],
          extractedFiles: [],
        };
      }
    }

    const partialDirAbs = `${params.targetExtractDirAbs}.ctn-partial`;
    const skippedEntries: ZipSkippedEntryInfo[] = [];
    const cleanEntries: Array<{ entry: yauzl.Entry; safeRelPath: string }> = [];
    const emptyDirsInsideZip: string[] = [];
    let cleanTotalBytes = 0;

    for (let i = 0; i < rawEntries.length; i++) {
      const { entry } = rawEntries[i]!;
      const decodedName = decoded.decodedNames[i]!;
      const pathCheck = validateZipEntryPath(decodedName, partialDirAbs);

      if (!pathCheck.ok) {
        skippedEntries.push({
          entryName: decodedName,
          sizeBytes: entry.uncompressedSize,
          kind: 'zip_slip',
          note: pathCheck.reason ?? 'Đường dẫn mục trong ZIP không an toàn',
        });
        continue;
      }

      if (pathCheck.isDirectory) {
        if (pathCheck.safeRelPath) {
          emptyDirsInsideZip.push(pathCheck.safeRelPath);
        }
        continue;
      }

      const entryBase = basename(pathCheck.safeRelPath);
      if (isExecutableFileName(entryBase)) {
        skippedEntries.push({
          entryName: pathCheck.safeRelPath,
          sizeBytes: entry.uncompressedSize,
          kind: 'executable_in_zip',
          note: 'Bỏ qua file thực thi nằm trong ZIP',
        });
        continue;
      }

      if (isIgnoredFile(entryBase) || isOfficeLockFile(entryBase)) {
        skippedEntries.push({
          entryName: pathCheck.safeRelPath,
          sizeBytes: entry.uncompressedSize,
          kind: 'junk_in_zip',
          note: 'Bỏ qua file rác hệ thống nằm trong ZIP',
        });
        continue;
      }

      cleanEntries.push({ entry, safeRelPath: pathCheck.safeRelPath });
      cleanTotalBytes += entry.uncompressedSize;
    }

    if (!params.apply) {
      return {
        status: 'extracted_or_ready',
        guessedEncoding: decoded.guessedEncoding,
        decodedSamples,
        cleanFileCount: cleanEntries.length,
        cleanTotalBytes,
        skippedEntries,
        extractedFiles: [],
      };
    }

    // --apply mode: extract into `<target>.ctn-partial`, verify CRC32 on every file, then rename
    params.onBeforeExtract?.();

    if (existsSync(toFsPath(partialDirAbs))) {
      await rm(toFsPath(partialDirAbs), { recursive: true, force: true });
    }
    await mkdir(toFsPath(partialDirAbs), { recursive: true });

    const extractedFiles: ExtractedFileRecord[] = [];
    try {
      for (const dirRel of emptyDirsInsideZip) {
        await mkdir(toFsPath(join(partialDirAbs, ...dirRel.split('/'))), { recursive: true });
      }

      for (const item of cleanEntries) {
        const nonCollidingRel = resolveCollisionInsidePartial(partialDirAbs, item.safeRelPath);
        const destAbs = join(partialDirAbs, ...nonCollidingRel.split('/'));
        const written = await extractSingleEntryWithCrc(zipfile, item.entry, destAbs);
        extractedFiles.push({
          relPath: nonCollidingRel.split(sep).join('/'),
          size: written,
        });
      }

      await rename(toFsPath(partialDirAbs), toFsPath(params.targetExtractDirAbs));
    } catch (err) {
      await rm(toFsPath(partialDirAbs), { recursive: true, force: true }).catch(() => {});
      const msg = err instanceof Error ? err.message : String(err);
      return {
        status: 'manual_review',
        manualReviewReason: `Lỗi khi giải nén / sai CRC (${msg})`,
        guessedEncoding: decoded.guessedEncoding,
        decodedSamples,
        cleanFileCount: 0,
        cleanTotalBytes: 0,
        skippedEntries: [],
        extractedFiles: [],
      };
    }

    return {
      status: 'extracted_or_ready',
      guessedEncoding: decoded.guessedEncoding,
      decodedSamples,
      cleanFileCount: extractedFiles.length,
      cleanTotalBytes,
      skippedEntries,
      extractedFiles,
    };
  } finally {
    try {
      zipfile.close();
    } catch {
      // Ignore close error
    }
  }
}
