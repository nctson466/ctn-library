import type { FileKind } from '../../../src/shared/files';

export interface PrepareOptions {
  rootDir: string;
  quarantineDir: string;
  apply: boolean;
  noHash: boolean;
  reportDir?: string;
}

export interface UndoOptions {
  journalPath: string;
}

export interface ExtractedFileRecord {
  relPath: string;
  size: number;
}

export interface QuarantineMoveJournalEntry {
  seq: number;
  ts: string;
  phase: 'intent' | 'done';
  op: 'quarantine_move';
  src: string;
  dest: string;
  size: number;
}

export interface ExtractZipJournalEntry {
  seq: number;
  ts: string;
  phase: 'intent' | 'done';
  op: 'extract_zip';
  zipSrc: string;
  zipQuarantineDest: string;
  zipSize: number;
  extractedDir: string;
  extractedFiles: ExtractedFileRecord[];
}

export type JournalEntry = QuarantineMoveJournalEntry | ExtractZipJournalEntry;

export interface CsvDetailRow {
  loai: string;
  duong_dan: string;
  kich_thuoc: number | '';
  hanh_dong: string;
  ghi_chu: string;
}

export interface ManualReviewItem {
  relPath: string;
  sizeBytes: number;
  reason: string;
}

export interface GuessedZipEncodingInfo {
  zipRelPath: string;
  encoding: string;
  sampleDecodedNames: string[];
}

export interface ZipOutcomeSummary {
  zipRelPath: string;
  zipSizeBytes: number;
  targetRelDir: string;
  extractedFileCount: number;
  extractedTotalBytes: number;
  skippedInsideCount: number;
  zipSlipBlockedCount: number;
  guessedEncoding?: string;
  decodedSamples: string[];
}

export interface QuarantinedItemInfo {
  category: 'executable' | 'junk' | 'zip_original';
  relPath: string;
  quarantineRelPath: string;
  sizeBytes: number;
  reason: string;
}

export interface DuplicateGroupInfo {
  md5: string;
  sizeBytes: number;
  wastedBytes: number;
  relPaths: string[];
}

export interface PathIssueInfo {
  issueType:
    'long_path' | 'trailing_space_or_dot' | 'invalid_chars' | 'zero_byte' | 'over_5gb' | 'non_nfc';
  relPath: string;
  sizeBytes: number;
  note: string;
}

export interface ActiveFileInfo {
  absPath: string;
  relPath: string;
  name: string;
  kind: FileKind;
  sizeBytes: number;
  virtualFromDryRunZip?: boolean;
}

export interface PrepareRunResult {
  apply: boolean;
  noHash: boolean;
  rootDir: string;
  quarantineRunDir: string;
  reportDir: string;
  reportMdPath: string;
  detailCsvPath: string;
  journalPath?: string;
  elapsedMs: number;
  cleanedLeftoverPartials: string[];
  totalActiveFiles: number;
  totalActiveBytes: number;
  byKind: Record<FileKind, { count: number; bytes: number }>;
  zipOutcomes: ZipOutcomeSummary[];
  guessedZipEncodings: GuessedZipEncodingInfo[];
  manualReviewItems: ManualReviewItem[];
  quarantinedItems: QuarantinedItemInfo[];
  duplicateGroups: DuplicateGroupInfo[];
  pathIssues: PathIssueInfo[];
  emptyDirs: string[];
  csvRows: CsvDetailRow[];
}

export interface UndoRunResult {
  journalPath: string;
  restoredFiles: number;
  removedExtractedDirs: number;
  skippedWarnings: string[];
}
