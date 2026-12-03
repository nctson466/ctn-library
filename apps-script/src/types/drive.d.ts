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

  interface DriveService {
    Files: FilesCollection;
  }
}

declare const Drive: DriveV3.DriveService;
