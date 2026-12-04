import { isIgnoredFile, kindFromName, type FileKind } from '../../../src/shared/files';
import { tagsFromPath } from '../../../src/shared/tagging';
import { formatVietnamTime } from './state';
import type { DriveItem, ListChildrenFn, QueueEntry, ScannedFile } from './types';

export const DRIVE_FOLDER_MIME = 'application/vnd.google-apps.folder';
export const DRIVE_SHORTCUT_MIME = 'application/vnd.google-apps.shortcut';
const GOOGLE_APPS_PREFIX = 'application/vnd.google-apps.';

export interface ScanStepResult {
  collectedFiles: ScannedFile[];
  remainingQueue: QueueEntry[];
  foldersScannedDelta: number;
  done: boolean;
}

export function classifyDriveItem(item: DriveItem): 'folder' | 'skip' | FileKind {
  if (item.mimeType === DRIVE_FOLDER_MIME) {
    return 'folder';
  }
  if (item.mimeType === DRIVE_SHORTCUT_MIME) {
    return 'skip';
  }
  if (isIgnoredFile(item.name)) {
    return 'skip';
  }
  if (item.mimeType.startsWith(GOOGLE_APPS_PREFIX)) {
    return 'doc';
  }
  return kindFromName(item.name);
}

/**
 * Runs BFS traversal over the given folder queue until either the queue is empty
 * or shouldStop() returns true (e.g. approaching the 4.5-minute Apps Script budget).
 * Always checks shouldStop() after each Drive API page so mid-folder pagination is preserved.
 */
export function runScanStep(
  initialQueue: readonly QueueEntry[],
  listChildren: ListChildrenFn,
  shouldStop: () => boolean,
): ScanStepResult {
  const queue: QueueEntry[] = initialQueue.map((entry) => ({ ...entry }));
  const collectedFiles: ScannedFile[] = [];
  let foldersScannedDelta = 0;

  while (queue.length > 0) {
    if (shouldStop()) {
      break;
    }

    const current = queue.shift()!;
    const page = listChildren(current.folderId, current.pageToken || undefined);

    if (!current.pageToken) {
      foldersScannedDelta++;
    }

    const childFolders: QueueEntry[] = [];
    for (const item of page.files) {
      const classification = classifyDriveItem(item);
      if (classification === 'skip') {
        continue;
      }
      if (classification === 'folder') {
        const nextPath = current.folderPath ? `${current.folderPath}/${item.name}` : item.name;
        childFolders.push({
          folderId: item.id,
          folderPath: nextPath,
          pageToken: '',
        });
        continue;
      }

      const fullPath = current.folderPath ? `${current.folderPath}/${item.name}` : item.name;
      const autoTags = tagsFromPath(fullPath).join(', ');
      const sizeNum = item.size ? Number(item.size) : 0;
      const sizeBytes = Number.isFinite(sizeNum) && sizeNum > 0 ? sizeNum : 0;

      collectedFiles.push({
        id: item.id,
        name: item.name,
        kind: classification,
        folder: current.folderPath,
        autoTags,
        sizeBytes,
        md5: item.md5Checksum ?? '',
        modifiedTime: item.modifiedTime ? formatVietnamTime(item.modifiedTime) : '',
        parentFolderId: current.folderId,
      });
    }

    // Preserve deterministic order: if current folder still has more pages,
    // put its next page at the front and append discovered child folders at the back.
    for (const child of childFolders) {
      queue.push(child);
    }
    if (page.nextPageToken) {
      queue.unshift({
        folderId: current.folderId,
        folderPath: current.folderPath,
        pageToken: page.nextPageToken,
      });
    }
  }

  return {
    collectedFiles,
    remainingQueue: queue,
    foldersScannedDelta,
    done: queue.length === 0,
  };
}
