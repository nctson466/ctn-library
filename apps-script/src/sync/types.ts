import type { FileKind } from '../../../src/shared/files';

export interface DriveItem {
  id: string;
  name: string;
  mimeType: string;
  size?: string;
  md5Checksum?: string;
  modifiedTime?: string;
}

export interface DriveListPage {
  files: DriveItem[];
  nextPageToken?: string;
}

export type ListChildrenFn = (folderId: string, pageToken?: string) => DriveListPage;

export interface QueueEntry {
  folderId: string;
  folderPath: string;
  pageToken: string;
}

export interface ScannedFile {
  id: string;
  name: string;
  kind: FileKind;
  folder: string;
  autoTags: string;
  sizeBytes: number;
  md5: string;
  modifiedTime: string;
}

export type SyncPhase = 'scan' | 'merge';

export interface SyncState {
  runId: string;
  startedAtMs: number;
  startedAtStr: string;
  updatedAtMs: number;
  phase: SyncPhase;
  confirmMassDelete: boolean;
  foldersScanned: number;
  fileRowCount: number;
  errorCount: number;
  elapsedMs: number;
  turns: number;
}

export interface SyncConfig {
  rootFolderId: string;
  deleteThresholdPercent: number;
  deleteThresholdCount: number;
  alertEmail: string;
}

export interface MergeOptions {
  scanTimeStr: string;
  deleteThresholdPercent: number;
  deleteThresholdCount: number;
  confirmMassDelete: boolean;
}

export interface MergeStats {
  added: number;
  updated: number;
  markedDeleted: number;
  restored: number;
  missingCount: number;
  previousActiveCount: number;
}

export type CellValue = string | number;

export interface MergeResult {
  manualTagColIndex: number;
  leftBlock: CellValue[][];
  rightBlock: CellValue[][];
  appendedRows: CellValue[][];
  stats: MergeStats;
  massDeleteBlocked: boolean;
  warning: string;
  activeFiles: ScannedFile[];
}

export interface DuplicateGroupRow {
  md5: string;
  sizeMB: number;
  count: number;
  wastedMB: number;
  id: string;
  name: string;
  folder: string;
  link: string;
}

export interface SyncLogEntry {
  startedAt: string;
  finishedAt: string;
  foldersScanned: number;
  added: number;
  updated: number;
  markedDeleted: number;
  warning: string;
  note: string;
}
