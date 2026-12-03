export const FILE_KINDS = ['audio', 'video', 'image', 'pdf', 'doc', 'other'] as const;

export type FileKind = (typeof FILE_KINDS)[number];

const EXTENSION_KIND_MAP: Readonly<Record<string, FileKind>> = {
  // Image
  jpg: 'image',
  jpeg: 'image',
  png: 'image',
  gif: 'image',
  webp: 'image',
  bmp: 'image',
  jfif: 'image',
  heic: 'image',
  svg: 'image',
  tif: 'image',
  tiff: 'image',
  // Audio
  mp3: 'audio',
  wav: 'audio',
  m4a: 'audio',
  flac: 'audio',
  ogg: 'audio',
  aac: 'audio',
  wma: 'audio',
  // Video
  mp4: 'video',
  mov: 'video',
  avi: 'video',
  mkv: 'video',
  webm: 'video',
  wmv: 'video',
  m4v: 'video',
  '3gp': 'video',
  // PDF
  pdf: 'pdf',
  // Documents & slides
  doc: 'doc',
  docx: 'doc',
  ppt: 'doc',
  pptx: 'doc',
  xls: 'doc',
  xlsx: 'doc',
  txt: 'doc',
  rtf: 'doc',
  odt: 'doc',
  ods: 'doc',
  odp: 'doc',
  csv: 'doc',
  md: 'doc',
};

const IGNORED_EXACT_NAMES = new Set([
  'desktop.ini',
  'thumbs.db',
  'folder.jpg',
  'albumartsmall.jpg',
  '.ds_store',
]);

const IGNORED_SUFFIX = '.ctn-partial';

function extractBaseName(filePathOrName: string): string {
  const normalized = filePathOrName.replace(/\\/g, '/');
  const lastSlash = normalized.lastIndexOf('/');
  return lastSlash >= 0 ? normalized.slice(lastSlash + 1) : normalized;
}

export function kindFromName(filePathOrName: string): FileKind {
  const baseName = extractBaseName(filePathOrName).trim();
  const lastDot = baseName.lastIndexOf('.');
  if (lastDot <= 0 || lastDot === baseName.length - 1) {
    return 'other';
  }
  const ext = baseName.slice(lastDot + 1).toLowerCase();
  return EXTENSION_KIND_MAP[ext] ?? 'other';
}

export function isIgnoredFile(filePathOrName: string): boolean {
  const baseName = extractBaseName(filePathOrName).trim().toLowerCase();
  if (!baseName) {
    return true;
  }
  if (IGNORED_EXACT_NAMES.has(baseName)) {
    return true;
  }
  return baseName.endsWith(IGNORED_SUFFIX);
}
