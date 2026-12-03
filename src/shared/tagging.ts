import { normalize } from './normalize';

const NUMBER_PREFIX_RE = /^\d{1,3}[.)\-_\s]+(.+)$/;
const NEW_FOLDER_RE = /^new folder( \d+)?$/;

export function stripNumberPrefix(segment: string): string {
  const trimmed = segment.trim();
  const match = NUMBER_PREFIX_RE.exec(trimmed);
  return match?.[1] ? match[1].trim() : trimmed;
}

function removeExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot <= 0) {
    return fileName;
  }
  return fileName.slice(0, lastDot);
}

function isMeaninglessFolder(normalizedFolder: string): boolean {
  return (
    normalizedFolder === '' || normalizedFolder === 'cu' || NEW_FOLDER_RE.test(normalizedFolder)
  );
}

function isSingleSongFolder(folderName: string, fileName: string): boolean {
  const folderWords = normalize(stripNumberPrefix(folderName)).split(' ').filter(Boolean);
  if (folderWords.length === 0) {
    return false;
  }
  const fileStem = removeExtension(fileName);
  const fileWords = new Set(normalize(stripNumberPrefix(fileStem)).split(' ').filter(Boolean));
  return folderWords.every((word) => fileWords.has(word));
}

/**
 * Derives flat tags from a relative file path (using `/` or `\`) according to
 * the 6 tagging rules in docs/briefs/brief-d-test-cases.md.
 */
export function tagsFromPath(filePath: string): string[] {
  const nfcPath = filePath.normalize('NFC');
  const segments = nfcPath.split(/[\\/]+/).filter((part) => part.trim().length > 0);
  if (segments.length <= 1) {
    return [];
  }

  const fileName = segments[segments.length - 1] ?? '';
  const folderSegments = segments.slice(0, -1);

  const lastFolder = folderSegments[folderSegments.length - 1];
  if (lastFolder !== undefined && isSingleSongFolder(lastFolder, fileName)) {
    folderSegments.pop();
  }

  const result: string[] = [];
  const seen = new Set<string>();

  for (const folder of folderSegments) {
    const cleaned = stripNumberPrefix(folder);
    const key = normalize(cleaned);
    if (isMeaninglessFolder(key)) {
      continue;
    }
    if (seen.has(key)) {
      continue;
    }
    seen.add(key);
    result.push(cleaned);
  }

  return result;
}
