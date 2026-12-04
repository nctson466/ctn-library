import { createHash } from 'node:crypto';
import { constants as fsConstants, createReadStream, existsSync } from 'node:fs';
import { copyFile, mkdir, readdir, rename, rm, stat, unlink } from 'node:fs/promises';
import { basename, dirname, extname, join, relative, resolve, sep } from 'node:path';

export const EXECUTABLE_EXTENSIONS = new Set([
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
  'lnk',
  'url',
]);

export const MANUAL_ARCHIVE_EXTENSIONS = new Set(['rar', '7z']);

/**
 * Adds Windows extended-length prefix (`\\?\` or `\\?\UNC\`) on win32 when path length >= 240
 * so fs operations do not fail with ENAMETOOLONG / MAX_PATH errors.
 */
export function toFsPath(absPath: string, platform: NodeJS.Platform = process.platform): string {
  if (platform !== 'win32') {
    return absPath;
  }
  if (absPath.startsWith('\\\\?\\')) {
    return absPath;
  }
  if (absPath.length < 240) {
    return absPath;
  }
  if (absPath.startsWith('\\\\')) {
    return `\\\\?\\UNC\\${absPath.slice(2)}`;
  }
  return `\\\\?\\${absPath}`;
}

function normalizeForComparison(absPath: string, isWindows: boolean): string {
  const resolved = resolve(absPath).replace(/[\\/]+$/, '');
  return isWindows ? resolved.replace(/\//g, '\\').toLowerCase() : resolved;
}

/**
 * Checks whether candidatePath equals or is nested inside parentPath (or vice versa when bidirectional).
 */
export function isSameOrSubPath(
  parentPath: string,
  candidatePath: string,
  isWindows: boolean = process.platform === 'win32',
): boolean {
  const p = normalizeForComparison(parentPath, isWindows);
  const c = normalizeForComparison(candidatePath, isWindows);
  if (p === c) {
    return true;
  }
  const separator = isWindows ? '\\' : '/';
  return c.startsWith(`${p}${separator}`);
}

export function validateSafeDirectories(
  rootDir: string,
  quarantineDir: string,
  reportDir: string,
  isWindows: boolean = process.platform === 'win32',
): void {
  if (isSameOrSubPath(rootDir, quarantineDir, isWindows)) {
    throw new Error(
      `Thư mục cách ly (--quarantine "${quarantineDir}") KHÔNG ĐƯỢC trùng hoặc nằm bên trong thư mục gốc (--root "${rootDir}"), nếu không Google Drive sẽ đẩy cả file cách ly lên mạng.`,
    );
  }
  if (isSameOrSubPath(quarantineDir, rootDir, isWindows)) {
    throw new Error(
      `Thư mục gốc (--root "${rootDir}") KHÔNG ĐƯỢC nằm bên trong thư mục cách ly (--quarantine "${quarantineDir}").`,
    );
  }
  if (isSameOrSubPath(rootDir, reportDir, isWindows)) {
    throw new Error(
      `Thư mục báo cáo (--report-dir "${reportDir}") KHÔNG ĐƯỢC trùng hoặc nằm bên trong thư mục gốc (--root "${rootDir}").`,
    );
  }
}

export function isExecutableFileName(fileName: string): boolean {
  const base = basename(fileName).trim();
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) {
    return false;
  }
  return EXECUTABLE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

export function isOfficeLockFile(fileName: string): boolean {
  const base = basename(fileName).trim();
  return base.startsWith('~$') && base.length > 2;
}

export function isManualArchiveFileName(fileName: string): boolean {
  const base = basename(fileName).trim();
  const dot = base.lastIndexOf('.');
  if (dot <= 0 || dot === base.length - 1) {
    return false;
  }
  return MANUAL_ARCHIVE_EXTENSIONS.has(base.slice(dot + 1).toLowerCase());
}

export function isZipFileName(fileName: string): boolean {
  return /\.zip$/i.test(basename(fileName).trim());
}

/**
 * Finds a non-colliding directory path for extracting a ZIP archive:
 * `<stem>`, then `<stem> (giai nen)`, `<stem> (giai nen 2)`, `<stem> (giai nen 3)`...
 * Never overwrites an existing file or directory.
 */
export function findExtractTargetDir(
  zipAbsPath: string,
  reservedPaths: ReadonlySet<string> = new Set(),
): string {
  const parentDir = dirname(zipAbsPath);
  const base = basename(zipAbsPath);
  const stem = base.replace(/\.zip$/i, '');

  const isTaken = (candidate: string): boolean => {
    const key = process.platform === 'win32' ? candidate.toLowerCase() : candidate;
    return reservedPaths.has(key) || existsSync(toFsPath(candidate));
  };

  const first = join(parentDir, stem);
  if (!isTaken(first)) {
    return first;
  }

  const second = join(parentDir, `${stem} (giai nen)`);
  if (!isTaken(second)) {
    return second;
  }

  let counter = 2;
  while (true) {
    const next = join(parentDir, `${stem} (giai nen ${counter})`);
    if (!isTaken(next)) {
      return next;
    }
    counter++;
  }
}

/**
 * Finds a non-colliding file path inside the quarantine directory so moving never overwrites.
 */
export function findNonCollidingFileDest(desiredDest: string): string {
  if (!existsSync(toFsPath(desiredDest))) {
    return desiredDest;
  }
  const dir = dirname(desiredDest);
  const ext = extname(desiredDest);
  const stem = basename(desiredDest, ext);
  let counter = 2;
  while (true) {
    const candidate = join(dir, `${stem} (${counter})${ext}`);
    if (!existsSync(toFsPath(candidate))) {
      return candidate;
    }
    counter++;
  }
}

/**
 * Moves a file safely without ever overwriting an existing destination.
 * If rename fails with EXDEV (cross-drive move on Windows, e.g. D:\ -> E:\),
 * copies with COPYFILE_EXCL, verifies exact byte size, and only then unlinks source.
 */
export async function safeMoveFile(
  srcAbs: string,
  destAbs: string,
  renameImpl: (oldP: string, newP: string) => Promise<void> = rename,
): Promise<void> {
  const fsSrc = toFsPath(srcAbs);
  const fsDest = toFsPath(destAbs);

  if (existsSync(fsDest)) {
    throw new Error(`Đích di chuyển đã tồn tại, từ chối ghi đè: ${destAbs}`);
  }

  await mkdir(toFsPath(dirname(destAbs)), { recursive: true });

  try {
    await renameImpl(fsSrc, fsDest);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException | undefined)?.code;
    if (code !== 'EXDEV') {
      throw err;
    }

    const srcInfo = await stat(fsSrc);
    await copyFile(fsSrc, fsDest, fsConstants.COPYFILE_EXCL);
    const destInfo = await stat(fsDest);
    if (destInfo.size !== srcInfo.size) {
      await unlink(fsDest).catch(() => {});
      throw new Error(
        `Kích thước bản sao khác ổ đĩa không khớp (${destInfo.size} !== ${srcInfo.size}) cho ${srcAbs}`,
      );
    }
    await unlink(fsSrc);
  }
}

/**
 * Computes MD5 checksum of a file via 64 KB read stream chunks (constant O(1) memory even on >5 GB videos).
 */
export function computeFileMd5Stream(absPath: string): Promise<string> {
  return new Promise<string>((resolveHash, rejectHash) => {
    const hash = createHash('md5');
    const stream = createReadStream(toFsPath(absPath), { highWaterMark: 64 * 1024 });
    stream.on('data', (chunk) => hash.update(chunk));
    stream.on('error', rejectHash);
    stream.on('end', () => resolveHash(hash.digest('hex')));
  });
}

/**
 * Finds and cleans leftover `<dir>.ctn-partial` directories inside rootDir from a previously
 * interrupted `--apply` run (dry-run only lists them without deleting).
 */
export async function handleLeftoverPartialDirs(
  rootDir: string,
  apply: boolean,
): Promise<string[]> {
  const foundRelPaths: string[] = [];

  async function walk(currentDir: string): Promise<void> {
    const entries = await readdir(toFsPath(currentDir), { withFileTypes: true });
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const fullPath = join(currentDir, entry.name);
      if (entry.name.toLowerCase().endsWith('.ctn-partial')) {
        const rel = relative(rootDir, fullPath).split(sep).join('/');
        foundRelPaths.push(rel);
        if (apply) {
          await rm(toFsPath(fullPath), { recursive: true, force: true });
        }
        continue;
      }
      await walk(fullPath);
    }
  }

  await walk(rootDir);
  return foundRelPaths;
}
