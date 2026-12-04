import { resolve, sep } from 'node:path';
import iconv from 'iconv-lite';

export const UTF8_FLAG_MASK = 0x0800;

export const CANDIDATE_ENCODINGS = ['cp1258', 'cp437', 'windows-1252'] as const;
export type LegacyZipEncoding = (typeof CANDIDATE_ENCODINGS)[number];

const VIETNAMESE_ACCENTED_RE =
  /[àáảãạăằắẳẵặâầấẩẫậèéẻẽẹêềếểễệìíỉĩịòóỏõọôồốổỗộơờớởỡợùúủũụưừứửữựỳýỷỹỵđÀÁẢÃẠĂẰẮẲẴẶÂẦẤẨẪẬÈÉẺẼẸÊỀẾỂỄỆÌÍỈĨỊÒÓỎÕỌÔỒỐỔỖỘƠỜỚỞỠỢÙÚỦŨỤƯỪỨỬỮỰỲÝỶỸỴĐ]/;

const SAFE_ASCII_CHAR_RE = /^[A-Za-z0-9 _\-.,()[\]+&'~!@#$%^={};`\\/]+$/;

// Box-drawing, block elements (common cp437 false positives on Vietnamese bytes), and rare Latin-1 symbols
const MOJIBAKE_PENALTY_RE =
  /[\u2500-\u257f\u2580-\u259f¤¦¨ª«¬®¯±²³µ¶¸¹º»¼½¾¿×÷ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ]/;

export interface RawZipNameInput {
  rawBytes: Buffer;
  generalPurposeBitFlag: number;
}

export interface DecodedZipNamesResult {
  decodedNames: string[];
  guessedEncoding?: string;
}

const VN_COMBINING_TONE_RE = /[\u0300\u0301\u0303\u0309\u0323]/;

/**
 * Encodes a Unicode Vietnamese string into genuine Windows-1258 (CP1258) bytes:
 * base vowels (including ă, â, ê, ô, ơ, ư, đ) remain precomposed while the 5 tone marks
 * (`\u0300..\u0323`) are represented as CP1258 combining tone bytes (`0xCC, 0xEC, 0xD2, 0xDE, 0xF2`).
 */
export function encodeVietnameseToCp1258(text: string): Buffer {
  const win1258Form = Array.from(text.normalize('NFC'))
    .map((ch) => {
      const nfd = ch.normalize('NFD');
      const last = nfd[nfd.length - 1] ?? '';
      if (nfd.length > 1 && VN_COMBINING_TONE_RE.test(last)) {
        return nfd.slice(0, -1).normalize('NFC') + last;
      }
      return ch;
    })
    .join('');
  return iconv.encode(win1258Form, 'cp1258');
}

function isPurePrintableAscii(buf: Buffer): boolean {
  for (let i = 0; i < buf.length; i++) {
    const b = buf[i]!;
    if (b < 0x20 || b > 0x7e) {
      return false;
    }
  }
  return true;
}

function tryStrictUtf8(buf: Buffer): string | null {
  try {
    const decoder = new TextDecoder('utf-8', { fatal: true });
    return decoder.decode(buf).normalize('NFC');
  } catch {
    return null;
  }
}

/**
 * Scores a candidate decoded filename (already normalized to NFC) for Vietnamese plausibility.
 */
export function scoreDecodedVietnameseName(nfcName: string): number {
  let score = 0;
  for (const ch of nfcName) {
    const code = ch.codePointAt(0) ?? 0;
    if (ch === '\uFFFD' || code < 0x20 || (code >= 0x7f && code <= 0x9f)) {
      score -= 25;
    } else if (VIETNAMESE_ACCENTED_RE.test(ch)) {
      score += 4;
    } else if (MOJIBAKE_PENALTY_RE.test(ch)) {
      score -= 6;
    } else if (SAFE_ASCII_CHAR_RE.test(ch)) {
      score += 1;
    } else {
      score -= 2;
    }
  }
  return score;
}

/**
 * Decodes all entry names of a ZIP archive:
 * - Entries with Bit 11 (0x0800) set use UTF-8 directly.
 * - Pure ASCII entries use ASCII directly.
 * - Non-UTF8-flagged entries with high bytes (>= 0x80) check strict UTF-8 first,
 *   otherwise evaluate cp1258, cp437, windows-1252 in order and pick the highest-scoring encoding,
 *   normalizing to NFC so cp1258 combining tone marks compose cleanly into standard Vietnamese characters.
 */
export function decodeZipEntryNames(entries: readonly RawZipNameInput[]): DecodedZipNamesResult {
  const needsGuessIndices: number[] = [];
  const resultNames: string[] = new Array<string>(entries.length).fill('');

  entries.forEach((entry, idx) => {
    const hasUtf8Flag = (entry.generalPurposeBitFlag & UTF8_FLAG_MASK) !== 0;
    if (hasUtf8Flag) {
      resultNames[idx] = entry.rawBytes.toString('utf8').normalize('NFC');
    } else if (isPurePrintableAscii(entry.rawBytes)) {
      resultNames[idx] = entry.rawBytes.toString('ascii');
    } else {
      needsGuessIndices.push(idx);
    }
  });

  if (needsGuessIndices.length === 0) {
    return { decodedNames: resultNames };
  }

  // First check if all non-flagged high-byte names are actually valid strict UTF-8 (e.g. macOS/Python zip)
  let allStrictUtf8 = true;
  const strictUtf8Candidates: string[] = [];
  for (const idx of needsGuessIndices) {
    const decoded = tryStrictUtf8(entries[idx]!.rawBytes);
    if (decoded === null || scoreDecodedVietnameseName(decoded) < 0) {
      allStrictUtf8 = false;
      break;
    }
    strictUtf8Candidates.push(decoded);
  }

  if (allStrictUtf8) {
    needsGuessIndices.forEach((entryIdx, k) => {
      resultNames[entryIdx] = strictUtf8Candidates[k]!;
    });
    return {
      decodedNames: resultNames,
      guessedEncoding: 'utf-8 (không cờ)',
    };
  }

  // Try cp1258, cp437, windows-1252 in exact priority order; ties keep earlier priority
  let bestEncoding: LegacyZipEncoding = 'cp1258';
  let bestScore = Number.NEGATIVE_INFINITY;
  let bestDecodedBatch: string[] = [];

  for (const enc of CANDIDATE_ENCODINGS) {
    let totalScore = 0;
    const batch: string[] = [];
    for (const idx of needsGuessIndices) {
      const nfc = iconv.decode(entries[idx]!.rawBytes, enc).normalize('NFC');
      totalScore += scoreDecodedVietnameseName(nfc);
      batch.push(nfc);
    }
    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestEncoding = enc;
      bestDecodedBatch = batch;
    }
  }

  needsGuessIndices.forEach((entryIdx, k) => {
    resultNames[entryIdx] = bestDecodedBatch[k]!;
  });

  return {
    decodedNames: resultNames,
    guessedEncoding: bestEncoding,
  };
}

export interface SafeZipEntryPathResult {
  ok: boolean;
  isDirectory: boolean;
  safeRelPath: string;
  reason?: string;
}

const DRIVE_PREFIX_RE = /^[A-Za-z]:/;
const WINDOWS_FORBIDDEN_SEGMENT_CHARS_RE = /[<>:"|?*]/g;

/**
 * Validates and normalizes an internal ZIP entry path, strictly blocking Zip Slip:
 * - Rejects leading `/` or `\`, Windows drive letters (`C:`), `..` traversal segments,
 *   NUL bytes, or any resolved destination escaping `targetRootAbs`.
 */
export function validateZipEntryPath(
  decodedEntryName: string,
  targetRootAbs: string,
): SafeZipEntryPathResult {
  if (!decodedEntryName || decodedEntryName.includes('\0')) {
    return { ok: false, isDirectory: false, safeRelPath: '', reason: 'Tên mục rỗng hoặc chứa NUL' };
  }

  const unified = decodedEntryName.replace(/\\/g, '/');
  const isDirectory = unified.endsWith('/');

  if (unified.startsWith('/') || DRIVE_PREFIX_RE.test(unified)) {
    return {
      ok: false,
      isDirectory,
      safeRelPath: '',
      reason: `Chặn zip-slip (đường dẫn tuyệt đối/ổ đĩa): ${decodedEntryName}`,
    };
  }

  const rawSegments = unified.split('/').filter((s) => s.length > 0);
  if (rawSegments.length === 0) {
    return { ok: true, isDirectory: true, safeRelPath: '' };
  }

  const cleanedSegments: string[] = [];
  for (const seg of rawSegments) {
    if (seg === '..' || seg === '.') {
      if (seg === '..') {
        return {
          ok: false,
          isDirectory,
          safeRelPath: '',
          reason: `Chặn zip-slip (chứa ".."): ${decodedEntryName}`,
        };
      }
      continue;
    }
    // Replace forbidden Windows chars inside segment if a non-Windows archive contained ':' or '?'
    const sanitized = seg
      .replace(WINDOWS_FORBIDDEN_SEGMENT_CHARS_RE, '_')
      .replace(/[. ]+$/, '')
      .trim();
    if (!sanitized || sanitized === '..' || sanitized === '.') {
      return {
        ok: false,
        isDirectory,
        safeRelPath: '',
        reason: `Tên đoạn thư mục/file không hợp lệ: ${decodedEntryName}`,
      };
    }
    cleanedSegments.push(sanitized);
  }

  if (cleanedSegments.length === 0) {
    return { ok: true, isDirectory: true, safeRelPath: '' };
  }

  const safeRelPath = cleanedSegments.join('/');
  const resolvedRoot = resolve(targetRootAbs);
  const resolvedTarget = resolve(resolvedRoot, ...cleanedSegments);

  if (resolvedTarget !== resolvedRoot && !resolvedTarget.startsWith(`${resolvedRoot}${sep}`)) {
    return {
      ok: false,
      isDirectory,
      safeRelPath: '',
      reason: `Chặn zip-slip (thoát ngoài thư mục đích): ${decodedEntryName}`,
    };
  }

  return {
    ok: true,
    isDirectory,
    safeRelPath,
  };
}
