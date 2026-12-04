/**
 * Minimal type declarations for Advanced Drive Service v3 (read-only subset used by CTN).
 */
declare namespace DriveV3 {
  interface File {
    id?: string;
    name?: string;
    mimeType?: string;
    size?: string;
    md5Checksum?: string;
    modifiedTime?: string;
    trashed?: boolean;
  }

  interface FileList {
    nextPageToken?: string;
    files?: File[];
  }

  interface FilesGetParams {
    fields?: string;
    supportsAllDrives?: boolean;
  }

  interface FilesListParams {
    q?: string;
    pageSize?: number;
    pageToken?: string;
    fields?: string;
    supportsAllDrives?: boolean;
    includeItemsFromAllDrives?: boolean;
  }

  interface FilesCollection {
    get(fileId: string, params?: FilesGetParams): File;
    list(params?: FilesListParams): FileList;
  }

  interface StartPageToken {
    startPageToken?: string;
  }

  interface Change {
    fileId?: string;
    removed?: boolean;
    file?: File;
  }

  interface ChangeList {
    newStartPageToken?: string;
    nextPageToken?: string;
    changes?: Change[];
  }

  interface ChangesGetStartPageTokenParams {
    supportsAllDrives?: boolean;
  }

  interface ChangesListParams {
    pageToken: string;
    pageSize?: number;
    fields?: string;
    supportsAllDrives?: boolean;
    includeItemsFromAllDrives?: boolean;
  }

  interface ChangesCollection {
    getStartPageToken(params?: ChangesGetStartPageTokenParams): StartPageToken;
    list(params: ChangesListParams): ChangeList;
  }

  interface DriveService {
    Files: FilesCollection;
    Changes?: ChangesCollection;
  }
}

declare const Drive: DriveV3.DriveService;
