import type { ScannedFile } from './types';

export type HygieneIssueKind = 'zip' | 'rar7z' | 'executable' | 'zeroByte';

export interface HygieneIssue {
  kind: HygieneIssueKind;
  label: string;
  file: ScannedFile;
  isNew: boolean;
}

export interface HygieneReport {
  allIssues: HygieneIssue[];
  newIssues: HygieneIssue[];
  counts: Record<HygieneIssueKind, number>;
  newCounts: Record<HygieneIssueKind, number>;
  warningSummary: string;
}

const OTHER_ARCHIVE_EXTENSIONS = new Set(['rar', '7z']);

const EXECUTABLE_EXTENSIONS = new Set([
  'exe',
  'msi',
  'bat',
  'cmd',
  'com',
  'scr',
  'vbs',
  'ps1',
  'jar',
  'apk',
  'dll',
]);

function extractExtension(fileName: string): string {
  const trimmed = fileName.trim();
  const dot = trimmed.lastIndexOf('.');
  if (dot <= 0 || dot === trimmed.length - 1) {
    return '';
  }
  return trimmed.slice(dot + 1).toLowerCase();
}

export function classifyHygieneIssue(
  file: ScannedFile,
): { kind: HygieneIssueKind; label: string } | null {
  const ext = extractExtension(file.name);
  if (ext === 'zip') {
    return { kind: 'zip', label: 'File nén .zip (chưa giải nén)' };
  }
  if (OTHER_ARCHIVE_EXTENSIONS.has(ext)) {
    return { kind: 'rar7z', label: `File nén .${ext} (chưa giải nén)` };
  }
  if (EXECUTABLE_EXTENSIONS.has(ext)) {
    return { kind: 'executable', label: `File thực thi (.${ext})` };
  }
  // Uploaded 0-byte binary files have an MD5 checksum; native Google Docs/Sheets/Slides have empty md5.
  if (file.sizeBytes === 0 && file.md5 !== '') {
    return { kind: 'zeroByte', label: 'File rỗng (0 byte)' };
  }
  return null;
}

/**
 * Inspects active Drive files for newly uploaded .zip/.rar/.7z archives, executables, and 0-byte files.
 * Read-only gatekeeper: produces warnings for Nhật ký and rows for tab Tổng quan.
 */
export function detectHygieneIssues(
  files: readonly ScannedFile[],
  newlyAddedIds: ReadonlySet<string> = new Set(),
): HygieneReport {
  const allIssues: HygieneIssue[] = [];
  const newIssues: HygieneIssue[] = [];
  const counts: Record<HygieneIssueKind, number> = {
    zip: 0,
    rar7z: 0,
    executable: 0,
    zeroByte: 0,
  };
  const newCounts: Record<HygieneIssueKind, number> = {
    zip: 0,
    rar7z: 0,
    executable: 0,
    zeroByte: 0,
  };

  for (const file of files) {
    const hit = classifyHygieneIssue(file);
    if (!hit) continue;

    const isNew = newlyAddedIds.has(file.id);
    const issue: HygieneIssue = {
      kind: hit.kind,
      label: hit.label,
      file,
      isNew,
    };
    allIssues.push(issue);
    counts[hit.kind] += 1;

    if (isNew) {
      newIssues.push(issue);
      newCounts[hit.kind] += 1;
    }
  }

  const parts: string[] = [];
  if (newCounts.zip > 0) parts.push(`${newCounts.zip} file .zip`);
  if (newCounts.rar7z > 0) parts.push(`${newCounts.rar7z} file .rar/.7z`);
  if (newCounts.executable > 0) parts.push(`${newCounts.executable} file thực thi`);
  if (newCounts.zeroByte > 0) parts.push(`${newCounts.zeroByte} file 0 byte`);

  const warningSummary =
    parts.length > 0
      ? `LƯU Ý FILE MỚI: phát hiện ${parts.join(', ')} vừa tải lên Drive (xem chi tiết ở tab Tổng quan).`
      : '';

  return {
    allIssues,
    newIssues,
    counts,
    newCounts,
    warningSummary,
  };
}
