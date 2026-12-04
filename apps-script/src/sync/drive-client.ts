import { DRIVE_FOLDER_MIME } from './scanner';
import { RETRY_DELAYS_MS, SyncConfigError, isConfigOrPermissionError, withRetry } from './state';
import type { DriveChangeCheckResult, DriveItem, DriveListPage } from './types';

const LIST_FIELDS = 'nextPageToken, files(id,name,mimeType,size,md5Checksum,modifiedTime)';

function escapeDriveQueryString(value: string): string {
  return value.replace(/\\/g, '\\\\').replace(/'/g, "\\'");
}

/**
 * Verifies that ROOT_FOLDER_ID exists, is accessible, is not trashed, and is a folder.
 * Throws SyncConfigError immediately on misconfiguration so we fail fast without retrying.
 */
export function verifyRootFolder(folderId: string): void {
  const trimmed = folderId.trim();
  if (!trimmed) {
    throw new SyncConfigError(
      'Chưa điền ROOT_FOLDER_ID trong tab Cấu hình. Hãy dán ID thư mục CTN-Library từ Google Drive rồi thử lại.',
    );
  }

  let meta: DriveV3.File;
  try {
    meta = Drive.Files.get(trimmed, {
      fields: 'id,name,mimeType,trashed',
      supportsAllDrives: true,
    });
  } catch (err) {
    if (isConfigOrPermissionError(err)) {
      throw new SyncConfigError(
        `Không truy cập được thư mục gốc "${trimmed}" trên Drive (sai ID hoặc chưa có quyền xem).`,
      );
    }
    throw err;
  }

  if (meta.trashed) {
    throw new SyncConfigError(
      `Thư mục gốc "${trimmed}" đang nằm trong Thùng rác của Google Drive.`,
    );
  }
  if (meta.mimeType !== DRIVE_FOLDER_MIME) {
    throw new SyncConfigError(
      `ID "${trimmed}" trong tab Cấu hình không phải là một thư mục Drive.`,
    );
  }
}

/**
 * Fetches the current Drive Changes startPageToken (read-only) before starting a full scan.
 * Returns null safely if Drive.Changes is unavailable.
 */
export function fetchDriveStartPageToken(): string | null {
  try {
    if (!Drive.Changes) {
      return null;
    }
    const res = Drive.Changes.getStartPageToken({ supportsAllDrives: true });
    return res.startPageToken ? String(res.startPageToken).trim() : null;
  } catch (err) {
    console.warn('[CTN sync] Không lấy được startPageToken của Drive.Changes:', err);
    return null;
  }
}

/**
 * Performs a lightweight 1-call check on Drive.Changes to see if ANY file/folder changed
 * since savedToken. Returns null on error so the caller safely falls back to a full scan.
 */
export function checkDriveChangesSince(savedToken: string): DriveChangeCheckResult | null {
  try {
    if (!Drive.Changes || !savedToken.trim()) {
      return null;
    }
    const res = Drive.Changes.list({
      pageToken: savedToken.trim(),
      pageSize: 10,
      fields: 'newStartPageToken,nextPageToken,changes(fileId)',
      supportsAllDrives: true,
      includeItemsFromAllDrives: true,
    });
    const changes = res.changes ?? [];
    const hasChanges = changes.length > 0 || Boolean(res.nextPageToken);
    const nextToken = res.newStartPageToken ? String(res.newStartPageToken).trim() : savedToken;
    return { hasChanges, nextToken };
  } catch (err) {
    console.warn(
      '[CTN sync] Không kiểm tra nhanh được Drive.Changes, chuyển sang quét đầy đủ:',
      err,
    );
    return null;
  }
}

/**
 * Lists one page of non-trashed children of a Drive folder using Advanced Drive Service v3,
 * retrying transient API errors up to 3 times (1s, 2s, 4s).
 */
export function listFolderChildren(folderId: string, pageToken?: string): DriveListPage {
  const escapedId = escapeDriveQueryString(folderId);
  const res = withRetry(
    () =>
      Drive.Files.list({
        q: `'${escapedId}' in parents and trashed = false`,
        pageSize: 1000,
        pageToken,
        fields: LIST_FIELDS,
        supportsAllDrives: true,
        includeItemsFromAllDrives: true,
      }),
    RETRY_DELAYS_MS,
    (ms) => Utilities.sleep(ms),
  );

  const files: DriveItem[] = (res.files ?? [])
    .filter((f): f is DriveV3.File & { id: string; name: string; mimeType: string } =>
      Boolean(f.id && f.name && f.mimeType),
    )
    .map((f) => ({
      id: f.id,
      name: f.name,
      mimeType: f.mimeType,
      size: f.size,
      md5Checksum: f.md5Checksum,
      modifiedTime: f.modifiedTime,
    }));

  return {
    files,
    nextPageToken: res.nextPageToken,
  };
}
