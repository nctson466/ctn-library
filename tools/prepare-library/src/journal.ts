import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { readdir, rm, stat } from 'node:fs/promises';
import { dirname, join, relative, sep } from 'node:path';
import type {
  ExtractedFileRecord,
  ExtractZipJournalEntry,
  JournalEntry,
  QuarantineMoveJournalEntry,
  UndoRunResult,
} from './types';
import { safeMoveFile, toFsPath } from './win-fs';

export class JournalWriter {
  private seqCounter = 0;
  public readonly filePath: string;

  constructor(filePath: string) {
    this.filePath = filePath;
    mkdirSync(toFsPath(dirname(filePath)), { recursive: true });
  }

  public nextSeq(): number {
    this.seqCounter += 1;
    return this.seqCounter;
  }

  public writeQuarantineIntent(seq: number, src: string, dest: string, size: number): void {
    const entry: QuarantineMoveJournalEntry = {
      seq,
      ts: new Date().toISOString(),
      phase: 'intent',
      op: 'quarantine_move',
      src,
      dest,
      size,
    };
    this.appendLine(entry);
  }

  public writeQuarantineDone(seq: number, src: string, dest: string, size: number): void {
    const entry: QuarantineMoveJournalEntry = {
      seq,
      ts: new Date().toISOString(),
      phase: 'done',
      op: 'quarantine_move',
      src,
      dest,
      size,
    };
    this.appendLine(entry);
  }

  public writeExtractZipIntent(
    seq: number,
    zipSrc: string,
    zipQuarantineDest: string,
    zipSize: number,
    extractedDir: string,
  ): void {
    const entry: ExtractZipJournalEntry = {
      seq,
      ts: new Date().toISOString(),
      phase: 'intent',
      op: 'extract_zip',
      zipSrc,
      zipQuarantineDest,
      zipSize,
      extractedDir,
      extractedFiles: [],
    };
    this.appendLine(entry);
  }

  public writeExtractZipDone(
    seq: number,
    zipSrc: string,
    zipQuarantineDest: string,
    zipSize: number,
    extractedDir: string,
    extractedFiles: ExtractedFileRecord[],
  ): void {
    const entry: ExtractZipJournalEntry = {
      seq,
      ts: new Date().toISOString(),
      phase: 'done',
      op: 'extract_zip',
      zipSrc,
      zipQuarantineDest,
      zipSize,
      extractedDir,
      extractedFiles,
    };
    this.appendLine(entry);
  }

  private appendLine(entry: JournalEntry): void {
    appendFileSync(toFsPath(this.filePath), `${JSON.stringify(entry)}\n`, 'utf8');
  }
}

async function collectDirFilesWithSizes(dirAbs: string): Promise<Map<string, number>> {
  const map = new Map<string, number>();

  async function walk(current: string): Promise<void> {
    const entries = await readdir(toFsPath(current), { withFileTypes: true });
    for (const entry of entries) {
      const full = join(current, entry.name);
      if (entry.isDirectory()) {
        await walk(full);
      } else if (entry.isFile()) {
        const info = await stat(toFsPath(full));
        const rel = relative(dirAbs, full).split(sep).join('/');
        map.set(rel, info.size);
      }
    }
  }

  await walk(dirAbs);
  return map;
}

function matchesRecordedExtraction(
  actualFiles: Map<string, number>,
  expected: readonly ExtractedFileRecord[],
): boolean {
  if (actualFiles.size !== expected.length) {
    return false;
  }
  for (const exp of expected) {
    const actualSize = actualFiles.get(exp.relPath);
    if (actualSize === undefined || actualSize !== exp.size) {
      return false;
    }
  }
  return true;
}

/**
 * Replays `nhat-ky.jsonl` in reverse order to restore quarantined files and safely remove
 * unmodified script-extracted directories.
 */
export async function executeUndo(journalPath: string): Promise<UndoRunResult> {
  if (!existsSync(toFsPath(journalPath))) {
    throw new Error(`Không tìm thấy file nhật ký hoàn tác: ${journalPath}`);
  }

  const rawText = readFileSync(toFsPath(journalPath), 'utf8');
  const lines = rawText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);

  const parsedEntries: JournalEntry[] = [];
  for (const line of lines) {
    parsedEntries.push(JSON.parse(line) as JournalEntry);
  }

  // Clean any leftover .ctn-partial from incomplete intents first
  const doneSeqs = new Set<number>(
    parsedEntries.filter((e) => e.phase === 'done').map((e) => e.seq),
  );
  for (const entry of parsedEntries) {
    if (entry.phase === 'intent' && !doneSeqs.has(entry.seq) && entry.op === 'extract_zip') {
      const partialDir = `${entry.extractedDir}.ctn-partial`;
      if (existsSync(toFsPath(partialDir))) {
        await rm(toFsPath(partialDir), { recursive: true, force: true });
      }
    }
  }

  const doneEntries = parsedEntries.filter((e) => e.phase === 'done').reverse();
  let restoredFiles = 0;
  let removedExtractedDirs = 0;
  const skippedWarnings: string[] = [];

  for (const entry of doneEntries) {
    if (entry.op === 'quarantine_move') {
      if (!existsSync(toFsPath(entry.dest))) {
        skippedWarnings.push(`Bỏ qua khôi phục (không thấy file trong cách ly): ${entry.dest}`);
        continue;
      }
      if (existsSync(toFsPath(entry.src))) {
        skippedWarnings.push(`Không ghi đè vì tại vị trí gốc đã có file mới: ${entry.src}`);
        continue;
      }
      await safeMoveFile(entry.dest, entry.src);
      restoredFiles++;
      continue;
    }

    if (entry.op === 'extract_zip') {
      // 1. Remove extracted directory ONLY if its contents & sizes still match 100%
      if (existsSync(toFsPath(entry.extractedDir))) {
        const actualFiles = await collectDirFilesWithSizes(entry.extractedDir);
        if (matchesRecordedExtraction(actualFiles, entry.extractedFiles)) {
          await rm(toFsPath(entry.extractedDir), { recursive: true, force: false });
          removedExtractedDirs++;
        } else {
          skippedWarnings.push(
            `Giữ nguyên thư mục đã giải nén vì nội dung đã thay đổi sau khi giải nén: ${entry.extractedDir}`,
          );
        }
      }

      // 2. Restore original ZIP from quarantine
      if (!existsSync(toFsPath(entry.zipQuarantineDest))) {
        skippedWarnings.push(
          `Bỏ qua khôi phục ZIP gốc (không thấy trong cách ly): ${entry.zipQuarantineDest}`,
        );
      } else if (existsSync(toFsPath(entry.zipSrc))) {
        skippedWarnings.push(
          `Không ghi đè ZIP gốc vì vị trí cũ đã có file cùng tên: ${entry.zipSrc}`,
        );
      } else {
        await safeMoveFile(entry.zipQuarantineDest, entry.zipSrc);
        restoredFiles++;
      }
    }
  }

  return {
    journalPath,
    restoredFiles,
    removedExtractedDirs,
    skippedWarnings,
  };
}
